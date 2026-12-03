const db = require("../../config/db");
const R = require("./teacher-dashboard.rules");
const TimetableService = require("../timetable/timetable.service");
const ClassCourseTeacherLinkModel = require("../classes/class-course-teacher-link.model");
const { withRunInfo } = require("../classes/class-former-members");
const { courseOrder } = require("../courses/session-numbering");

// The educator dashboard (3 Dec 2026): one request answering "what's on today and what needs
// me", across every hub the educator works at. Each part comes from the module that owns it, with
// that module's own rules (the calendar engine, the marking queue, follow-up cases, covers,
// mentor sessions, parent and hub check-ins, QA), so the dashboard always agrees with the page a
// row opens. A part that fails is left out (and logged), never the whole dashboard.

const PAST_DAYS = 120; // far enough back to say how far each class is through its course
const AHEAD_DAYS = 14;

const classLabel = (c) => (c ? [c.gradeName, String(c.streamName || "").trim().replace(/\s+/g, " ")].filter(Boolean).join(" · ") : "Class");
const personName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(" ").trim();
const dayKey = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || "").slice(0, 10));

async function part(name, run, fallback) {
  try {
    return await run();
  } catch (err) {
    console.error(`[teacher-dashboard] ${name}:`, err.message);
    return fallback;
  }
}

// The educator's classes (every class they're linked to on any course), with hub, learners and run.
async function classesOf(teacherId) {
  const links = await ClassCourseTeacherLinkModel.findByTeacherId(teacherId);
  const classIds = [...new Set(links.map((l) => l.classId))];
  if (!classIds.length) return { classes: [], links };
  const rows = await db("classes").whereIn("id", classIds).select("id", "gradeName", "streamName", "schoolId", "curriculumId", "status");
  const hubIds = [...new Set(rows.map((c) => c.schoolId).filter(Boolean))];
  const hubs = hubIds.length ? await db("learning_hubs").whereIn("id", hubIds).select("id", "name", "deliveryMode", "isHomeLearning", "status") : [];
  const hubOf = new Map(hubs.map((h) => [h.id, h]));
  const counts = await db("learner_hub_links").whereIn("classId", classIds).where({ status: "active" }).groupBy("classId").select("classId").count({ n: "*" });
  const countOf = new Map(counts.map((r) => [r.classId, Number(r.n) || 0]));
  const withRun = await withRunInfo(rows.map((c) => ({ ...c, learnerCount: countOf.get(c.id) || 0 })));
  const classes = withRun
    .filter((c) => (c.status || "active") !== "inactive")
    .map((c) => {
      const hub = hubOf.get(c.schoolId) || null;
      return {
        id: c.id, name: classLabel(c), gradeName: c.gradeName, streamName: c.streamName || "",
        hubId: c.schoolId || null, hubName: hub?.name || null, homeLearning: !!hub?.isHomeLearning,
        online: hub?.deliveryMode === "virtual", learnerCount: c.learnerCount,
        run: c.bootcampRun ? { name: c.bootcampRun.name, state: c.bootcampRun.state, startDate: c.bootcampRun.startDate, endDate: c.bootcampRun.endDate } : null,
        courseIds: [...new Set(links.filter((l) => l.classId === c.id).map((l) => l.courseId))],
      };
    });
  return { classes, links };
}

// Each course's sessions in the course pages' order (to count how far a class is).
async function sessionOrders(courseIds) {
  if (!courseIds.length) return new Map();
  const [sessions, modules] = await Promise.all([
    db("course_sessions").whereIn("courseId", courseIds).select("id", "courseId", "moduleId", "order"),
    db("course_modules").whereIn("courseId", courseIds).select("id", "courseId", "name", "order"),
  ]);
  const out = new Map();
  for (const courseId of courseIds) {
    const ordered = courseOrder(sessions.filter((s) => s.courseId === courseId), modules.filter((m) => m.courseId === courseId));
    out.set(courseId, ordered.map((s) => s.id));
  }
  return out;
}

const lessonOut = (e, now, teacherId) => ({
  key: `${e.classId}|${e.courseId}|${e.sessionId}|${e.date}|${e.startTime}`,
  date: e.date, startTime: e.startTime, endTime: e.endTime || null,
  classId: e.classId, className: e.coveringFor?.className || e.className || null, hubId: e.hubId || null, hubName: e.hubName || null,
  courseId: e.courseId, courseName: e.courseName || null,
  sessionId: e.sessionId, sessionTitle: e.sessionTitle || null, sessionNumber: e.sessionNumber || null, sessionCount: e.sessionCount || null, moduleName: e.moduleName || null,
  merged: !!e.merged, room: e.room || "", online: !!e.online, meetingLink: e.meetingLink || null,
  state: R.lessonState(e, now),
  coveredBy: R.coveredByOther(e, teacherId) ? e.cover.coverTeacherName || "another educator" : null,
  coverAsked: e.cover && e.cover.status !== "accepted" ? true : undefined,
  coveringFor: e.coveringFor ? { coverId: e.coveringFor.coverId, originalTeacherName: e.coveringFor.originalTeacherName || null } : null,
});

// Marking waiting in one class, grouped by what was handed in (one row per assessment issue).
async function markingFor(classes) {
  const Submissions = require("../assessments/submissions/assessment-submission.service");
  const groups = new Map();
  for (const cls of classes) {
    // eslint-disable-next-line no-await-in-loop
    const [classRows, standalone] = await Promise.all([
      Submissions.getSubmissionsNeedingGrading(cls.id).catch(() => []),
      Submissions.getStandaloneSubmissionsNeedingGrading(cls.id).catch(() => []),
    ]);
    for (const row of [...classRows, ...standalone]) {
      const issueId = row.reissueOf || (row.issue?.classId ? row.issue.id : null);
      const key = `${cls.id}|${issueId || row.assessment?.id || "other"}`;
      const g = groups.get(key) || {
        key, classId: cls.id, className: cls.name, hubId: cls.hubId, hubName: cls.hubName, issueId,
        assessmentName: row.assessment?.name || row.assessment?.title || "Assessment", assessmentType: row.assessment?.type || null,
        count: 0, oldestAt: null,
      };
      g.count += 1;
      const at = row.submission?.submittedAt || null;
      if (at && (!g.oldestAt || new Date(at) < new Date(g.oldestAt))) g.oldestAt = at;
      groups.set(key, g);
    }
  }
  const items = [...groups.values()].map((g) => ({ ...g, daysWaiting: R.daysWaiting(g.oldestAt) }))
    .sort((a, b) => b.daysWaiting - a.daysWaiting || b.count - a.count);
  return { total: items.reduce((n, g) => n + g.count, 0), items };
}

async function followupsFor(req) {
  const Cases = require("../analytics/analytics.cases");
  const out = await Cases.list(req, { view: "open" });
  const today = R.kenyaNow().date;
  const cases = (out.cases || []).map((c) => ({
    id: c.id, learnerName: c.learnerName || null, className: c.className || null, hubId: c.hubId || null, hubName: c.hubName || null,
    reason: c.reasonLabel || c.reason || null, summary: c.summary || null, dueOn: c.dueOn ? dayKey(c.dueOn) : null,
    overdue: !!c.overdue || (c.dueOn && dayKey(c.dueOn) < today), mine: c.ownerUserId === req.user.id, status: c.status,
  }));
  cases.sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.overdue) - Number(a.overdue) || String(a.dueOn || "9").localeCompare(String(b.dueOn || "9")));
  return { open: cases.length, mine: cases.filter((c) => c.mine).length, overdue: cases.filter((c) => c.overdue).length, items: cases.slice(0, 6) };
}

async function coversFor(teacherId, now) {
  const SessionCoverService = require("../session-covers/session-cover.service");
  const { forMe } = await SessionCoverService.listForTeacher(teacherId);
  const toAnswer = (forMe || []).filter((c) => c.status === "pending" && dayKey(c.date) >= now.date)
    .map((c) => ({ id: c.id, date: dayKey(c.date), startTime: c.startTime || null, className: c.className || null, hubId: c.hubId || null, hubName: c.hubName || null, courseName: c.courseName || null, sessionTitle: c.sessionTitle || null, askedBy: c.originalTeacherName || null }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { toAnswer };
}

async function bookingsFor(req) {
  const MentorBookingService = require("../mentor-bookings/mentor-booking.service");
  const rows = await MentorBookingService.list(req, {});
  const pick = (b) => ({ id: b.id, date: dayKey(b.date), startTime: b.startTime ? String(b.startTime).slice(0, 5) : null, endTime: b.endTime ? String(b.endTime).slice(0, 5) : null, learnerName: b.learner?.name || null, courseName: b.courseName || null, mode: b.mode || null, hubId: b.hubId || null, hubName: b.hubName || null });
  return {
    toMark: rows.filter((b) => b.state === "to_mark").map(pick).sort((a, b) => a.date.localeCompare(b.date)),
    today: rows.filter((b) => b.state === "today").map(pick).sort((a, b) => String(a.startTime).localeCompare(String(b.startTime))),
  };
}

async function parentCheckinsFor(req) {
  const MentorCheckinService = require("../mentor-checkins/mentor-checkin.service");
  const todo = await MentorCheckinService.listMeetings(req, { view: "todo" });
  const families = (m) => (m.learners || []).map((l) => l.firstName || l.name).filter(Boolean).join(" and ") || m.parentName || "A family";
  return {
    reportsToWrite: (todo.meetings || []).map((m) => ({ id: m.id, date: dayKey(m.date), startTime: m.startTime || null, className: m.className || null, hubId: m.hubId || null, hubName: m.hubName || null, family: families(m) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    count: todo.counts?.todo ?? (todo.meetings || []).length,
  };
}

async function hubCheckinsFor(req) {
  const CheckinService = require("../checkins/checkin.service");
  const due = await CheckinService.dueForMe(req);
  return (due || []).map((s) => ({ id: s.id, kind: s.kind, date: dayKey(s.scheduledDate), hubId: s.hubId || null, hubName: s.hubName || null, meetingLink: s.meetingLink || null }));
}

async function qaFor(teacherId, now) {
  const visits = await db("qa_visits").where({ teacherId }).whereIn("status", ["open", "submitted"]).orderBy("scheduledDate", "asc").limit(200)
    .select("id", "scheduledDate", "hubId", "visitType", "status", "submittedAt", "reply", "score");
  const hubIds = [...new Set(visits.map((v) => v.hubId).filter(Boolean))];
  const hubName = new Map(hubIds.length ? (await db("learning_hubs").whereIn("id", hubIds).select("id", "name")).map((h) => [h.id, h.name]) : []);
  const since = R.addDays(now.date, -60);
  return {
    // Reports sent to them in the last 60 days, not replied to yet.
    toReply: visits.filter((v) => v.status === "submitted" && !String(v.reply || "").trim() && v.submittedAt && dayKey(v.submittedAt) >= since)
      .map((v) => ({ id: v.id, date: dayKey(v.submittedAt), hubId: v.hubId || null, hubName: hubName.get(v.hubId) || null, score: v.score == null ? null : Number(v.score) })),
    // Announced visits coming up (a surprise visit is never shown before its report).
    upcoming: visits.filter((v) => v.status === "open" && v.visitType === "announced" && dayKey(v.scheduledDate) >= now.date && dayKey(v.scheduledDate) <= R.addDays(now.date, AHEAD_DAYS))
      .map((v) => ({ id: v.id, date: dayKey(v.scheduledDate), hubId: v.hubId || null, hubName: hubName.get(v.hubId) || null })),
  };
}

// Their figures for this month and lately, from the performance profile's cache (never worked out
// here: the profile refreshes it nightly and when opened).
async function monthFor(teacherId, now) {
  const row = await db("educator_stats").where({ teacherId }).first("stats", "computedAt");
  if (!row) return null;
  const s = typeof row.stats === "string" ? JSON.parse(row.stats) : row.stats || {};
  const month = now.date.slice(0, 7);
  const thisMonth = (s.hours?.byMonth || []).find((m) => m.month === month);
  return {
    hoursThisMonth: thisMonth ? Number(thisMonth.hours) || 0 : 0,
    hours90: Number(s.hours?.last90Days) || 0,
    learnersTaught: Number(s.learnersTaught) || 0,
    rating: s.rating?.count >= 3 ? { average: s.rating.smoothed ?? s.rating.average, count: s.rating.count } : { average: null, count: Number(s.rating?.count) || 0 },
    // Nothing timetabled in the 90 days means nothing to measure, not 0%.
    reliability: s.reliability?.rate == null || !Number(s.reliability.planned) ? null : Number(s.reliability.rate),
    computedAt: row.computedAt,
  };
}

const TeacherDashboardService = {
  async build(req) {
    const teacher = req.ownTeacher;
    if (!teacher) return { teacher: null };
    const now = R.kenyaNow();
    const from = R.addDays(now.date, -PAST_DAYS);
    const to = R.addDays(now.date, AHEAD_DAYS);

    const { classes } = await classesOf(teacher.id);
    const calendar = await part("calendar", () => TimetableService.resolveTeacherCalendar(teacher.id, from, to), { events: [] });
    const events = calendar.events || [];
    const extras = await part("extras", () => require("../timetable/timetable-planner.service").teacherExtras(teacher.id, now.date, to), []);

    // Attendance already taken, and days the timetable closed as not marked, for the lookback.
    const classIds = classes.map((c) => c.id);
    const since = R.addDays(now.date, -R.ATTENDANCE_LOOKBACK_DAYS);
    const coverClassIds = [...new Set(events.filter((e) => e.coveringFor).map((e) => e.classId))];
    const allClassIds = [...new Set([...classIds, ...coverClassIds])];
    const [takenRows, closedRows] = allClassIds.length ? await Promise.all([
      db("attendance").whereIn("classId", allClassIds).whereRaw("DATE(date) >= ?", [since]).distinct("classId", db.raw("DATE_FORMAT(date, '%Y-%m-%d') as day")),
      db("session_occurrences").whereIn("classId", allClassIds).where("date", ">=", since).where({ attendanceState: "locked_not_marked" }).select("classId", db.raw("DATE_FORMAT(date, '%Y-%m-%d') as day")),
    ]) : [[], []];
    const taken = new Set(takenRows.map((r) => `${r.classId}|${r.day}`));
    const closed = new Set(closedRows.map((r) => `${r.classId}|${r.day}`));
    const learnerCount = new Map(classes.map((c) => [c.id, c.learnerCount]));
    // A class they cover counts its learners too (it isn't one of theirs).
    if (coverClassIds.length) {
      const extra = await db("learner_hub_links").whereIn("classId", coverClassIds).where({ status: "active" }).groupBy("classId").select("classId").count({ n: "*" });
      for (const r of extra) if (!learnerCount.has(r.classId)) learnerCount.set(r.classId, Number(r.n) || 0);
    }
    const attendance = R.attendanceGaps(events, { now, teacherId: teacher.id, taken, closed, learnerCount })
      .map((e) => ({ ...lessonOut(e, now, teacher.id), today: e.date === now.date }));

    // Lessons today, tomorrow, and the week; each lesson today says whether its register is in.
    const lessons = events.filter((e) => e.date >= now.date && e.date <= to).map((e) => ({ ...lessonOut(e, now, teacher.id), attendanceTaken: taken.has(`${e.classId}|${e.date}`) }));
    // This week, Monday to Sunday: lessons per hub (the page's hub filter adds them up), and the
    // mentor sessions and parent check-ins beside them.
    const weekExtras = await part("weekExtras", () => require("../timetable/timetable-planner.service").teacherExtras(teacher.id, R.weekOf(now.date)[0], R.weekOf(now.date)[6]), []);
    const week = R.weekOf(now.date).map((date) => {
      const byHub = {};
      for (const e of events) if (e.date === date && !R.coveredByOther(e, teacher.id)) byHub[e.hubId || "none"] = (byHub[e.hubId || "none"] || 0) + 1;
      return { date, byHub, other: weekExtras.filter((x) => x.date === date).length };
    });

    // How far each class is through each of its courses, and its next lesson.
    const orders = await part("progress", () => sessionOrders([...new Set(classes.flatMap((c) => c.courseIds))]), new Map());
    const courseNames = new Map(classes.length ? (await db("courses").whereIn("id", [...new Set(classes.flatMap((c) => c.courseIds))]).select("id", "name")).map((c) => [c.id, c.name]) : []);

    const [marking, followups, covers, bookings, parentCheckins, hubCheckins, qa, month] = await Promise.all([
      part("marking", () => markingFor(classes), { total: 0, items: [] }),
      part("followups", () => followupsFor(req), { open: 0, mine: 0, overdue: 0, items: [] }),
      part("covers", () => coversFor(teacher.id, now), { toAnswer: [] }),
      part("bookings", () => bookingsFor(req), { toMark: [], today: [] }),
      part("parentCheckins", () => parentCheckinsFor(req), { reportsToWrite: [], count: 0 }),
      part("hubCheckins", () => hubCheckinsFor(req), []),
      part("qa", () => qaFor(teacher.id, now), { toReply: [], upcoming: [] }),
      part("month", () => monthFor(teacher.id, now), null),
    ]);

    const markingByClass = new Map();
    for (const g of marking.items) markingByClass.set(g.classId, (markingByClass.get(g.classId) || 0) + g.count);
    const gapsByClass = new Map();
    for (const a of attendance) gapsByClass.set(a.classId, (gapsByClass.get(a.classId) || 0) + 1);

    const classesOut = classes.map((c) => {
      const mine = events.filter((e) => e.classId === c.id && !e.coveringFor);
      const next = mine.find((e) => e.date > now.date || (e.date === now.date && R.lessonState(e, now) !== "done"));
      const courses = c.courseIds.map((courseId) => ({
        id: courseId, name: courseNames.get(courseId) || "Course",
        ...R.courseProgress(orders.get(courseId) || [], mine.filter((e) => e.courseId === courseId), now),
      }));
      return {
        ...c, courses,
        next: next ? { date: next.date, startTime: next.startTime, courseName: next.courseName || null, sessionTitle: next.sessionTitle || null } : null,
        waiting: { marking: markingByClass.get(c.id) || 0, attendance: gapsByClass.get(c.id) || 0 },
      };
    }).sort((a, b) => Number(a.run?.state === "ended") - Number(b.run?.state === "ended") || Number(!a.learnerCount) - Number(!b.learnerCount) || String(a.next?.date || "9999").localeCompare(String(b.next?.date || "9999")) || a.name.localeCompare(b.name));

    const hubs = [];
    const seen = new Set();
    for (const c of classesOut) if (c.hubId && !seen.has(c.hubId)) { seen.add(c.hubId); hubs.push({ id: c.hubId, name: c.hubName || "Hub", homeLearning: c.homeLearning }); }

    // The sidebar's counts: things waiting on this educator, per page.
    const badges = {
      attendance: attendance.length,
      assessments: marking.total,
      followups: followups.mine || 0,
      covers: covers.toAnswer.length,
      bookings: bookings.toMark.length,
      mentorCheckins: parentCheckins.count || 0,
      checkins: hubCheckins.filter((s) => s.kind === "write").length,
      qa: qa.toReply.length,
    };

    return {
      teacher: { id: teacher.id, firstName: teacher.firstName || null, lastName: teacher.lastName || null, photo: teacher.photo || null, name: personName(teacher) },
      now, hubs, classes: classesOut,
      lessons, extras, week,
      todo: { attendance, marking, followups, covers: covers.toAnswer, bookings, parentCheckins, hubCheckins, qa },
      month, badges,
    };
  },
};

module.exports = TeacherDashboardService;
