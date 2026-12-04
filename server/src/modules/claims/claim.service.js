const crypto = require("crypto");
const db = require("../../config/db");
const { sessionNumbering, placeFields } = require("../courses/session-numbering");
const ClaimModel = require("./claim.model");
const ClaimSettingsModel = require("./claim-settings.model");
const ClaimNotifications = require("./claim.notifications");
const ClassCourseTeacherLinkModel = require("../classes/class-course-teacher-link.model");
const ClassModel = require("../classes/class.model");
const CourseModel = require("../courses/course.model");
const SessionModel = require("../courses/session.model");
const LearningHubModel = require("../learning-hubs/learning-hub.model");
const TeacherModel = require("../teachers/teacher.model");
const TeacherHubLinkModel = require("../teachers/teacher-hub-link.model");
const UserModel = require("../auth/user.model");
const { rolesOf } = require("../auth/account-roles");
const AttendanceModel = require("../attendance/attendance.model");
const TimetableModel = require("../timetable/timetable.model");
const TimetableVersionModel = require("../timetable/timetable-version.model");
const { validOn } = require("../timetable/timetable.rules");
const CourseScheduleModel = require("../timetable/course-schedule.model");
const TimetableService = require("../timetable/timetable.service");
const SessionOccurrenceService = require("../timetable/session-occurrence.service");
const SessionOccurrenceModel = require("../timetable/session-occurrence.model");
const ReportService = require("../reports/report.service");
const LearnerHubLinkModel = require("../learners/learner-hub-link.model");
const Rules = require("./claim.rules");

// Educator claims — how an educator gets paid for a course they teach.
//
// Only part-time educators claim (teachers.employmentType; full time is a tag only). A part-time
// educator is tagged with one or more ways of being paid (teachers.payRateTypes): per session,
// per hour, per day or "base plus", each at the workspace's rates (Settings → Educator pay —
// claim-settings.model.js). On each course they choose one; once a claim on that course is live,
// the course stays on that choice so an advance and the full payment add up.
//
//   session    a course's sessions
//   hourly     the hours taught — each delivered session's timetable slot on the day it ran; the
//              sessions still to come count at the course's usual slot length
//   daily      the days taught — the dates with a delivered session; the sessions still to come
//              count as days at the course's usual sessions per day
//   base_plus  a course's sessions, each paid Base plus's own session rate (the base — set apart
//              from the per-session rate) plus the commission for every learner enrolled in the
//              class — e.g. KSh 500 + 12 learners × KSh 50 =
//              KSh 1,100 a session. The learners are counted when the figures are worked out
//              (and fixed on a claim when it is sent).
//
// Since 4 Dec 2026 a course with two or more modules is claimed one MODULE at a time; a course
// with one module is claimed whole (claim.rules.js has the rules and the figures). For each
// module (or the whole course), its value is those units × the rate, rounded to a whole shilling:
//   advance  a fixed share of the module's value (30% unless the workspace changed it), once,
//            while the module is still running — and, when the workspace sets a minimum
//            coverage, only once that much of the module is delivered (a % of its sessions OR a
//            number of sessions, whichever comes first; counted in delivered sessions whichever
//            way the educator is paid);
//   full     the module's delivered sessions not yet paid for, less what's left of its advance,
//            once every session of the module has been delivered. Modules are claimed in any order.
//
// A session counts as delivered once its date has passed on the class's timetable and it wasn't
// cancelled (session_occurrences is the durable record — see session-occurrence.service.js). A
// cancelled session isn't paid for, so it comes off the course's value too.
//
// Every figure on a claim is fixed when it is submitted. Where it goes next depends on whether
// the educator has a supervisor (teachers.supervisorId — see supervisor.service.js):
//   with one     the supervisor approves or declines it; an approved claim is the admin's to pay.
//   without one  it goes straight to the admin, who approves or declines it and then pays.
// A declined claim always carries a reason the educator sees, and they can claim again.

const DAY_MS = 24 * 60 * 60 * 1000;
const PENDING = ["pending_supervisor", "pending_admin"];

const todayStr = () => new Date().toISOString().slice(0, 10);
const wholeShillings = (value) => Math.round(Number(value) || 0);
const resolveCalendar = (args) => TimetableService.resolveCalendar(args);
const percent = (done, of) => (of > 0 ? Math.round((done / of) * 100) : null);

function fail(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

function hoursBetween(startTime, endTime) {
  if (!startTime || !endTime) return 0;
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  return Math.max(0, (eh * 60 + em - (sh * 60 + sm)) / 60);
}

// The supervisor an educator's claims go to — null when they have none, or when the account they
// point at is gone, switched off (deactivated — their claims go to the admin) or no longer a
// supervisor.
async function supervisorOf(teacher) {
  if (!teacher?.supervisorId) return null;
  const user = await UserModel.findById(teacher.supervisorId);
  return user && !user.deactivatedAt && rolesOf(user).includes("supervisor") ? { id: user.id, name: user.name } : null;
}

const classLabel = (cls) => [cls?.gradeName, cls?.streamName].filter(Boolean).join(" ").trim() || null;
const teacherName = (teacher) => [teacher?.firstName, teacher?.lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

// The class's past sessions as the timetable records them. The sync is what creates those
// records from the calendar; if it can't run (a class with a half-configured timetable) the
// records already on file are still the right answer.
async function occurrencesFor(classId) {
  try {
    return await SessionOccurrenceService.syncClassOccurrences(classId, resolveCalendar);
  } catch (err) {
    console.error(`[claims] could not sync sessions for class ${classId}:`, err.message);
    return SessionOccurrenceModel.findByClassId(classId);
  }
}

const RATE_TYPES = ["session", "hourly", "daily", "base_plus"];
const RATE_KEY = { session: "sessionRate", hourly: "hourlyRate", daily: "dailyRate" };
const RATE_NAME = { session: "session", hourly: "hourly", daily: "daily", base_plus: "Base plus" };
const RATE_PHRASE = { session: "per session", hourly: "by the hour", daily: "by the day", base_plus: "on Base plus" };

// Learners enrolled in each class (active links), for Base plus: { classId → count }.
async function enrolledCounts(classIds) {
  const links = await LearnerHubLinkModel.findByClassIds(classIds);
  const byClass = new Map();
  for (const link of links) {
    if (link.status !== "active" || !link.classId) continue;
    if (!byClass.has(link.classId)) byClass.set(link.classId, new Set());
    byClass.get(link.classId).add(link.learnerId);
  }
  return new Map(classIds.map((id) => [id, byClass.get(id)?.size || 0]));
}

function parseList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

const isFullTime = (teacher) => teacher?.employmentType === "full_time";

// A claim for mentor sessions: its sessions, and freeing them when it's declined or withdrawn.
const releaseBookings = (claimId) => db("mentor_bookings").where({ claimId }).update({ claimId: null });

// A claim for sessions covered for another educator (modules/session-covers/, 19 Nov 2026): its
// covers, and freeing them when it's declined or withdrawn.
const releaseCovers = (claimId) => db("session_covers").where({ claimId }).update({ claimId: null, educatorPay: null });
const releaseFor = (claim) => (claim.type === "bookings" ? releaseBookings(claim.id) : claim.type === "covers" ? releaseCovers(claim.id) : null);

// What one covered session pays this educator: their own way of being paid (in their order), at
// the workspace's rates — per session, Base plus (with the class's learners), by the hour (the
// session's slot), or a day. Null when none of theirs has a rate.
function coverPay(teacher, cover, settings, learnerCount) {
  for (const t of rateTypesOf(teacher)) {
    if (t === "session" && settings.sessionRate) return { rateType: t, amount: wholeShillings(settings.sessionRate) };
    if (t === "base_plus" && settings.basePlusSessionRate && settings.commissionRate) return { rateType: t, amount: wholeShillings(settings.basePlusSessionRate + learnerCount * settings.commissionRate) };
    const hours = hoursBetween(cover.startTime, cover.endTime);
    if (t === "hourly" && settings.hourlyRate && hours > 0) return { rateType: t, amount: wholeShillings(hours * settings.hourlyRate) };
    if (t === "daily" && settings.dailyRate) return { rateType: t, amount: wholeShillings(settings.dailyRate) };
  }
  return null;
}

// The covers this educator taught and hasn't claimed yet: accepted, the day has come, and the
// session wasn't cancelled. Each with what it pays.
async function unclaimedCovers(teacher) {
  const rows = await db("session_covers").where({ coverTeacherId: teacher.id, status: "accepted" }).whereNull("claimId").where("date", "<=", todayStr()).orderBy("date", "asc");
  const out = [];
  for (const cover of rows) {
    const occurrence = (await occurrencesFor(cover.classId)).find((o) => o.sessionId === cover.sessionId && String(o.date).slice(0, 10) === cover.date);
    if (occurrence?.status === "cancelled") continue;
    const [settings, learners, course, cls, original] = await Promise.all([
      ClaimSettingsModel.get(cover.ownerAdminId),
      enrolledCounts([cover.classId]),
      CourseModel.findById(cover.courseId),
      ClassModel.findById(cover.classId),
      cover.originalTeacherId ? TeacherModel.findById(cover.originalTeacherId) : null,
    ]);
    const pay = coverPay(teacher, cover, settings, learners.get(cover.classId) || 0);
    out.push({ ...cover, pay, courseName: course?.name || "Course", className: classLabel(cls), originalTeacherName: original ? teacherName(original) : null });
  }
  return out;
}
async function bookingsOfClaim(claimId) {
  const rows = await db("mentor_bookings").where({ claimId }).orderBy("date", "asc").select("id", "date", "startTime", "minutes", "status", "learnerId", "courseName", "sessionTitle", "educatorPay");
  const learners = new Map((rows.length ? await db("learners").whereIn("id", [...new Set(rows.map((r) => r.learnerId))]).select("id", "firstName", "lastName") : []).map((l) => [l.id, [l.firstName, l.lastName].filter(Boolean).join(" ")]));
  return rows.map((r) => ({ ...r, date: String(r.date).slice(0, 10), educatorPay: Number(r.educatorPay), learnerName: learners.get(r.learnerId) || null }));
}

// The ways this educator may be paid — their tags, in the usual order. An educator from before
// pay types existed has none stored and was paid per session.
function rateTypesOf(teacher) {
  const tagged = parseList(teacher?.payRateTypes).filter((t) => RATE_TYPES.includes(t));
  return tagged.length ? RATE_TYPES.filter((t) => tagged.includes(t)) : ["session"];
}

// Everything money-related about one (educator, class, course) on one way of paying — by module
// since 4 Dec 2026: see claim.rules.js for what a claim unit is and how each is worked out.
function buildFigures(args) {
  return Rules.courseFigures({ ...args, today: todayStr() });
}

// The figures for every way this educator may be paid on this course, and the one to show first.
// A course with a live claim stays on that claim's way of paying — every module of it too.
function buildOptions({ teacher, course, sessions, modules = [], occurrences, slots, pastSlots = [], settings, claims, learnerCount = 0 }) {
  const locked = claims.find((c) => c.status !== "rejected" && (c.type === "advance" || c.type === "full"))?.rateType || null;
  const types = locked ? [locked] : rateTypesOf(teacher);
  const options = types.map((rateType) => buildFigures({ course, sessions, modules, occurrences, slots, pastSlots, settings, claims, rateType, learnerCount }));
  // Show first the one that can be claimed on now, else the first.
  const primary = options.find((o) => o.canRequestFull || o.canRequestAdvance) || options[0];
  return { ...primary, rateLocked: Boolean(locked), rateOptions: options };
}

// Each course's modules (id, name, order), for the claim units.
async function modulesByCourse(courseIds) {
  const rows = courseIds.length ? await db("course_modules").whereIn("courseId", courseIds).select("id", "courseId", "name", "order") : [];
  const out = new Map(courseIds.map((id) => [id, []]));
  for (const row of rows) out.get(row.courseId)?.push(row);
  return out;
}

function describeCourse({ link, cls, course, hub }) {
  return {
    classId: cls.id,
    courseId: course.id,
    courseName: course.name,
    className: classLabel(cls),
    academicYear: cls.academicYear || null,
    isPrimary: Boolean(link?.isPrimary),
    hub: hub ? { id: hub.id, name: hub.name, hubType: hub.hubType, isHomeLearning: Boolean(hub.isHomeLearning) } : null,
  };
}

// The class, course and hub behind a link — null when the class or course no longer exists.
async function loadCourseContext(classId, courseId) {
  const [cls, course] = await Promise.all([ClassModel.findById(classId), CourseModel.findById(courseId)]);
  if (!cls || !course) return null;
  const hub = cls.schoolId ? await LearningHubModel.findById(cls.schoolId) : null;
  return { cls, course, hub };
}

const ClaimService = {
  // --- The educator's side ------------------------------------------------------------------

  // Every course the educator teaches, with what each is worth and where its claim stands, plus
  // the totals across all of them. With `hubId`, only that hub's courses and claims (the portal's
  // hub picker — Home Learning is a hub too).
  async listMyCourses(teacher, { hubId } = {}) {
    // Full-time educators don't claim — the portal says so instead of listing courses.
    if (isFullTime(teacher)) {
      return { fullTime: true, currency: ClaimSettingsModel.DEFAULTS.currency, summary: null, courses: [] };
    }
    const links = await ClassCourseTeacherLinkModel.findByTeacherId(teacher.id);
    const claims = await ClaimModel.findAll({ teacherId: teacher.id });

    const classIds = [...new Set(links.map((l) => l.classId))];
    const courseIds = [...new Set(links.map((l) => l.courseId))];
    const [classes, courses, allSessions, allSlots, allPastSlots] = await Promise.all([
      Promise.all(classIds.map((id) => ClassModel.findById(id))),
      Promise.all(courseIds.map((id) => CourseModel.findById(id))),
      SessionModel.findByCourseIds(courseIds),
      TimetableModel.findByClassIds(classIds),
      TimetableVersionModel.findByClassIds(classIds),
    ]);
    const classById = new Map(classes.filter(Boolean).map((c) => [c.id, c]));
    const courseById = new Map(courses.filter(Boolean).map((c) => [c.id, c]));

    const hubIds = [...new Set([...classById.values()].map((c) => c.schoolId).filter(Boolean))];
    const hubs = await Promise.all(hubIds.map((id) => LearningHubModel.findById(id)));
    const hubById = new Map(hubs.filter(Boolean).map((h) => [h.id, h]));

    const learnersByClass = await enrolledCounts([...classById.keys()]);
    const modulesOf = await modulesByCourse([...courseById.keys()]);
    const occurrenceLists = await Promise.all([...classById.keys()].map((id) => occurrencesFor(id)));
    const occurrencesByClass = new Map([...classById.keys()].map((id, i) => [id, occurrenceLists[i]]));

    const adminIds = [...new Set([...hubById.values()].map((h) => h.ownerAdminId).filter(Boolean))];
    const settingsList = await Promise.all(adminIds.map((id) => ClaimSettingsModel.get(id)));
    const settingsByAdmin = new Map(adminIds.map((id, i) => [id, settingsList[i]]));

    // Sessions someone else taught as cover come off this educator's courses (session-covers/).
    const coveredAway = await require("../session-covers/session-cover.service").coveredByOthers(teacher.id, [...classById.keys()]);

    const rows = [];
    for (const link of links) {
      const cls = classById.get(link.classId);
      const course = courseById.get(link.courseId);
      if (!cls || !course) continue;
      const hub = hubById.get(cls.schoolId) || null;
      const settings = settingsByAdmin.get(hub?.ownerAdminId) || { ...ClaimSettingsModel.DEFAULTS };
      const courseClaims = claims.filter((c) => c.classId === cls.id && c.courseId === course.id);
      const figures = buildOptions({
        teacher,
        course,
        sessions: allSessions.filter((s) => s.courseId === course.id && !coveredAway.has(`${cls.id}|${s.id}`)),
        modules: modulesOf.get(course.id) || [],
        occurrences: occurrencesByClass.get(cls.id) || [],
        slots: allSlots.filter((s) => s.classId === cls.id),
        pastSlots: allPastSlots.filter((s) => s.classId === cls.id),
        settings,
        claims: courseClaims,
        learnerCount: learnersByClass.get(cls.id) || 0,
      });
      rows.push({
        ...describeCourse({ link, cls, course, hub }),
        ...figures,
        latestClaim: courseClaims[0] ? { id: courseClaims[0].id, type: courseClaims[0].type, status: courseClaims[0].status, amount: courseClaims[0].amount } : null,
      });
    }

    // A claim names its hub; one that doesn't goes by its class's.
    const claimHubId = (c) => c.hubId || classById.get(c.classId)?.schoolId || null;
    const shownRows = hubId ? rows.filter((r) => r.hub?.id === hubId) : rows;
    const shownClaims = hubId ? claims.filter((c) => claimHubId(c) === hubId) : claims;

    const live = shownClaims.filter((c) => c.status !== "rejected");
    const sum = (list) => list.reduce((total, c) => total + c.amount, 0);
    const paid = live.filter((c) => c.status === "paid");
    return {
      currency: shownRows[0]?.currency || rows[0]?.currency || ClaimSettingsModel.DEFAULTS.currency,
      summary: {
        courses: shownRows.length,
        totalValue: shownRows.reduce((total, r) => total + r.courseAmount, 0),
        earned: shownRows.reduce((total, r) => total + r.earnedAmount, 0),
        inReview: sum(live.filter((c) => PENDING.includes(c.status))),
        inReviewCount: live.filter((c) => PENDING.includes(c.status)).length,
        awaitingPayment: sum(live.filter((c) => c.status === "approved")),
        awaitingPaymentCount: live.filter((c) => c.status === "approved").length,
        paid: sum(paid),
        paidCount: paid.length,
        advancePaid: sum(paid.filter((c) => c.type === "advance")),
        hours: Math.round(shownRows.reduce((total, r) => total + r.hours, 0) * 10) / 10,
        sessionsDelivered: shownRows.reduce((total, r) => total + r.sessionsDelivered, 0),
      },
      courses: shownRows,
    };
  },

  // One course in full: its figures, and for every session each learner's attendance, whether
  // their assignment was graded and whether their report is done — the record behind the claim.
  // `requireLink` is off for a reviewer, who may be reading a claim whose educator has since
  // been moved off the course.
  async getCourseDetail({ teacherId, classId, courseId, requireLink = true }) {
    const teacher = await TeacherModel.findById(teacherId);
    const links = await ClassCourseTeacherLinkModel.findByClassAndCourse(classId, courseId);
    const link = links.find((l) => l.teacherId === teacherId) || null;
    if (requireLink && (!teacher || !link)) fail("You aren't assigned to this course", 404);

    const context = await loadCourseContext(classId, courseId);
    if (!context) fail("This course or class no longer exists", 404);
    const { cls, course, hub } = context;

    const [sessions, occurrences, slots, settings, claims, readiness, attendance, anchors, learnersByClass, modulesOf] = await Promise.all([
      SessionModel.findByCourseId(courseId),
      occurrencesFor(classId),
      TimetableModel.findAll({ classId }),
      ClaimSettingsModel.get(hub?.ownerAdminId),
      ClaimModel.findAll({ teacherId, classId, courseId }),
      ReportService.getReadinessForClassCourse(classId, courseId),
      AttendanceModel.findAll({ classId }),
      CourseScheduleModel.findByClassId(classId),
      enrolledCounts([classId]),
      modulesByCourse([courseId]),
    ]);
    const modules = modulesOf.get(courseId) || [];

    // Sessions someone else taught as cover aren't this educator's to claim (session-covers/).
    const coveredAway = teacher ? await require("../session-covers/session-cover.service").coveredByOthers(teacher.id, [classId]) : new Set();
    const ownSessions = sessions.filter((s) => !coveredAway.has(`${classId}|${s.id}`));
    const pastSlots = await TimetableVersionModel.findByClassId(classId);
    const figures = buildOptions({ teacher, course, sessions: ownSessions, modules, occurrences, slots, pastSlots, settings, claims, learnerCount: learnersByClass.get(classId) || 0 });
    // Which claim unit (module, or the whole course) each session belongs to. A session covered by
    // someone else is in none.
    const unitOfSession = new Map(Rules.claimUnits(ownSessions, modules).flatMap((u) => u.sessionIds.map((id) => [id, u.key])));
    const today = todayStr();

    // Where each session that hasn't happened yet is due to fall.
    const plannedDate = new Map();
    const anchor = anchors.find((a) => a.courseId === courseId);
    if (anchor) {
      try {
        const to = new Date(Date.now() + 400 * DAY_MS).toISOString().slice(0, 10);
        const { events } = await resolveCalendar({ classId, from: anchor.startDate, to });
        for (const e of events) if (e.courseId === courseId && !plannedDate.has(e.sessionId)) plannedDate.set(e.sessionId, e.date);
      } catch (err) {
        console.error(`[claims] could not resolve the calendar for class ${classId}:`, err.message);
      }
    }

    const attendanceByDate = new Map();
    for (const row of attendance) {
      if (!attendanceByDate.has(row.date)) attendanceByDate.set(row.date, new Map());
      attendanceByDate.get(row.date).set(row.learnerId, row.status);
    }

    const learners = readiness
      .map((row) => ({ id: row.learner.id, firstName: row.learner.firstName, lastName: row.learner.lastName, photo: row.learner.photo || null }))
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
    const readinessByLearner = new Map(readiness.map((row) => [row.learner.id, new Map(row.sessions.map((s) => [s.sessionId, s]))]));

    const totals = { attendanceMarked: 0, assignmentsGraded: 0, assignmentsExpected: 0, reportsDone: 0, reportsExpected: 0 };

    // Each unit's own records, so a module's claim carries the module's evidence.
    const unitTotals = new Map();
    const totalsOf = (key) => {
      if (!unitTotals.has(key)) unitTotals.set(key, { attendanceMarked: 0, assignmentsGraded: 0, assignmentsExpected: 0, reportsDone: 0, reportsExpected: 0 });
      return unitTotals.get(key);
    };

    const numbering = await sessionNumbering(courseId);
    const position = new Map(Rules.courseSessionOrder(sessions, modules).map((id, i) => [id, i]));
    const ordered = [...sessions].sort((a, b) => position.get(a.id) - position.get(b.id));
    const sessionRows = ordered.map((session, index) => {
      const own = occurrences.filter((o) => o.courseId === courseId && o.sessionId === session.id && o.date <= today);
      const occurrence = own.find((o) => o.status !== "cancelled") || own[0] || null;
      let state = "unscheduled";
      if (occurrence) state = occurrence.status === "cancelled" ? "cancelled" : "delivered";
      else if (plannedDate.has(session.id)) state = "upcoming";
      const date = occurrence?.date || plannedDate.get(session.id) || null;
      const marks = state === "delivered" ? attendanceByDate.get(date) || new Map() : new Map();
      const attendanceMarked = marks.size > 0;

      const rows = learners.map((learner) => {
        const work = readinessByLearner.get(learner.id)?.get(session.id);
        const required = work?.requiredCount || 0;
        const graded = work?.gradedCount || 0;
        let assignment = "none";
        if (required > 0) assignment = graded >= required ? "graded" : graded > 0 ? "partial" : "pending";
        let report = "none";
        if (required > 0) {
          // A session report now goes out once ONE of its assessments is marked (report.service.js),
          // so it only counts as done when all of them are — or it was filed "not submitted".
          const published = work?.report?.status === "published";
          if (published && work.report.content?.notSubmitted) report = "not_submitted";
          else if (published && graded >= required) report = "done";
          else report = "pending";
        }
        return {
          learnerId: learner.id,
          attendance: marks.get(learner.id) || null,
          assignment,
          gradedCount: graded,
          requiredCount: required,
          report,
          reportId: work?.report?.id || null,
        };
      });

      const withWork = rows.filter((r) => r.assignment !== "none");
      const graded = withWork.filter((r) => r.assignment === "graded").length;
      const reported = withWork.filter((r) => r.report === "done" || r.report === "not_submitted").length;
      const attended = rows.filter((r) => r.attendance === "present" || r.attendance === "late").length;
      const unitKey = unitOfSession.get(session.id) || null;
      if (state === "delivered") {
        for (const t of unitKey ? [totals, totalsOf(unitKey)] : [totals]) {
          if (attendanceMarked) t.attendanceMarked += 1;
          t.assignmentsGraded += graded;
          t.assignmentsExpected += withWork.length;
          t.reportsDone += reported;
          t.reportsExpected += withWork.length;
        }
      }

      return {
        id: session.id,
        // Within its module (19 Nov 2026).
        number: numbering.get(session.id)?.number ?? index + 1,
        moduleName: numbering.get(session.id)?.moduleName ?? null,
        // The claim unit it's paid in (a module's id, "other" or "course"); null when someone
        // else covered it.
        unitKey,
        title: session.title || null,
        date,
        state,
        taught: occurrence?.status === "taught",
        attendanceMarked,
        attendanceLocked: occurrence?.attendanceState === "locked_not_marked",
        attendancePercent: attendanceMarked ? percent(attended, rows.length) : null,
        assignmentPercent: percent(graded, withWork.length),
        reportPercent: percent(reported, withWork.length),
        learners: rows,
      };
    });

    const coEducatorIds = links.filter((l) => l.teacherId !== teacherId).map((l) => l.teacherId);
    const coEducators = coEducatorIds.length ? (await TeacherModel.findAll({ ids: coEducatorIds, includeRemoved: true })).map((t) => teacherName(t)) : [];

    const withEvidence = (unit) => ({
      ...unit,
      evidence: { learners: learners.length, sessionsTotal: unit.sessionsTotal, sessionsDelivered: unit.sessionsDelivered, ...totalsOf(unit.key) },
    });
    return {
      ...describeCourse({ link, cls, course, hub }),
      ...figures,
      units: figures.units.map(withEvidence),
      rateOptions: figures.rateOptions.map((o) => ({ ...o, units: o.units.map(withEvidence) })),
      ownerAdminId: hub?.ownerAdminId || null,
      teacher: teacher
        ? { id: teacher.id, name: teacherName(teacher), photo: teacher.photo || null, email: teacher.email || null, phone: teacher.phone || null, fullTime: isFullTime(teacher) }
        : null,
      // Who a claim submitted now would go to; null = straight to the admin.
      supervisor: await supervisorOf(teacher),
      coEducators,
      learners,
      sessions: sessionRows,
      evidence: {
        learners: learners.length,
        sessionsTotal: figures.sessionsTotal,
        sessionsDelivered: figures.sessionsDelivered,
        attendanceMarked: totals.attendanceMarked,
        assignmentsGraded: totals.assignmentsGraded,
        assignmentsExpected: totals.assignmentsExpected,
        reportsDone: totals.reportsDone,
        reportsExpected: totals.reportsExpected,
      },
      claims,
    };
  },

  // A claim for one unit of a course: a module, or the whole course when it has only one module
  // (claim.rules.js). `unitKey` is the unit's key — a module's id, "other", or "course"; an older
  // portal that sends none can still claim a course claimed as a whole.
  async submitClaim(teacher, { classId, courseId, unitKey, type, rateType = "session", invoiceUrl, invoiceFilename, note }) {
    if (isFullTime(teacher)) fail("Full-time educators don't claim payment for courses", 403);
    const detail = await ClaimService.getCourseDetail({ teacherId: teacher.id, classId, courseId });
    if (!detail.ownerAdminId) fail("This class isn't attached to a workspace that can pay claims", 409);

    // The way of paying they picked, as long as it's one of theirs (and the course's, once it
    // has a live claim).
    const figures = detail.rateOptions.find((o) => o.rateType === rateType);
    if (!figures) {
      fail(detail.rateLocked
        ? `This course is already being claimed ${RATE_PHRASE[detail.rateType] || "per session"}.`
        : "You can't claim this way. Ask the admin which ways of paying apply to you.", 409);
    }
    const unit = unitKey
      ? figures.units.find((u) => u.key === unitKey)
      : figures.units.length === 1 ? figures.units[0] : null;
    if (!unit) fail(unitKey ? "That module isn't part of this course any more. Reload the page." : "This course is claimed one module at a time. Choose the module.", unitKey ? 404 : 400);

    const blocked = type === "advance" ? unit.advanceBlocked : unit.fullBlocked;
    if (blocked) fail(blocked, 409);
    const amount = type === "advance" ? unit.advanceAmount : unit.balance;
    // A module payment whose advance covers all of it still closes the module, at nothing to pay.
    if (amount <= 0 && !(type === "full" && unit.advanceDeducted > 0)) fail(`There is nothing to claim for this ${unit.whole ? "course" : "module"} yet`, 409);
    if (amount > 0 && !invoiceUrl) fail("Upload your eTIMS invoice as a PDF", 400);

    let claim;
    try {
      claim = await ClaimModel.create({
        ownerAdminId: detail.ownerAdminId,
        teacherId: teacher.id,
        classId,
        courseId,
        hubId: detail.hub?.id || null,
        claimNumber: `CLM-${todayStr().replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        teacherName: teacherName(teacher),
        teacherEmail: teacher.email || null,
        teacherPhone: teacher.phone || null,
        courseName: detail.courseName,
        className: detail.className,
        hubName: detail.hub?.name || null,
        // The module claimed (null = the whole course).
        moduleId: unit.whole ? null : unit.moduleId,
        moduleName: unit.whole ? null : unit.moduleName,
        moduleNumber: unit.whole ? null : unit.moduleNumber,
        type,
        status: detail.supervisor ? "pending_supervisor" : "pending_admin",
        supervisorId: detail.supervisor?.id || null,
        supervisorName: detail.supervisor?.name || null,
        currency: figures.currency,
        rateType: figures.rateType,
        rate: figures.rate,
        // An advance is a share of the unit's whole value; a full claim pays for the sessions it
        // lists, at these units.
        unitsTotal: unit.unitsTotal,
        unitsDelivered: type === "full" ? unit.claimUnits : unit.unitsDelivered,
        sessionRate: figures.sessionRate,
        // Base plus: the learners and commission this claim was worked out on.
        learnerCount: figures.rateType === "base_plus" ? figures.learnerCount : null,
        commissionRate: figures.rateType === "base_plus" ? figures.commissionRate : null,
        sessionsTotal: unit.sessionsTotal,
        sessionsDelivered: unit.sessionsDelivered,
        // The unit's value (the module's, or the course's when claimed whole).
        courseAmount: unit.value,
        advanceDeducted: type === "full" ? unit.advanceDeducted : 0,
        deductions: type === "full" ? unit.deductions : null,
        sessionIds: type === "full" ? unit.claimSessionIds : null,
        amount: Math.max(0, amount),
        invoiceUrl: invoiceUrl || null,
        invoiceFilename: invoiceFilename || null,
        note: note || null,
        evidence: unit.evidence || detail.evidence,
        // One request of a kind per unit waiting for review at a time (cleared once decided).
        liveKey: Rules.liveKeyOf({ teacherId: teacher.id, classId, courseId, unitKey: unit.key, type }),
      });
    } catch (err) {
      if (err.code === "ER_DUP_ENTRY") fail(`This ${unit.whole ? "course" : "module"} already has a request like this being reviewed.`, 409);
      throw err;
    }
    await ClaimNotifications.submitted(claim);
    return claim;
  },

  // An educator can take back a claim nobody has acted on yet (wrong invoice attached, say).
  async withdrawClaim(teacher, id) {
    const claim = await ClaimModel.findById(id);
    if (!claim || claim.teacherId !== teacher.id) fail("Claim not found", 404);
    if (!PENDING.includes(claim.status)) fail("This claim has already been reviewed and can't be withdrawn", 409);
    const removed = await ClaimModel.deleteIfStatus(id, claim.status);
    if (!removed) fail("This claim has already been reviewed and can't be withdrawn", 409);
    await releaseFor(claim);
    return { message: "Claim withdrawn" };
  },

  listMine(teacher) {
    return ClaimModel.findAll({ teacherId: teacher.id });
  },

  // --- The reviewers' side ------------------------------------------------------------------

  async listForWorkspace(ownerAdminId, { status, teacherId } = {}) {
    const all = await ClaimModel.findAll({ ownerAdminId, teacherId });
    const counts = { pending_supervisor: 0, pending_admin: 0, approved: 0, paid: 0, rejected: 0 };
    const amounts = { ...counts };
    for (const claim of all) {
      counts[claim.status] += 1;
      amounts[claim.status] += claim.amount;
    }
    return { claims: status ? all.filter((c) => c.status === status) : all, counts, amounts };
  },

  async getOwned(id, ownerAdminId) {
    const claim = await ClaimModel.findById(id);
    if (!claim || claim.ownerAdminId !== ownerAdminId) fail("Claim not found", 404);
    return claim;
  },

  // A supervisor's own claims — the ones sent to them, whatever became of them since — and the
  // educators they currently supervise (including any who haven't claimed yet).
  async listForSupervisor(supervisorId) {
    const claims = await ClaimModel.findAll({ supervisorId });
    const teachers = (await TeacherModel.findAll()).filter((t) => t.supervisorId === supervisorId);

    // The schools (hubs) each educator works at — linked to, or teaching a class at — so a
    // supervisor looking after many schools can narrow down to one and its educators.
    const schoolIdsByTeacher = new Map();
    await Promise.all(teachers.map(async (t) => {
      const [hubLinks, classLinks] = await Promise.all([TeacherHubLinkModel.findByTeacherId(t.id), ClassCourseTeacherLinkModel.findByTeacherId(t.id)]);
      const classes = await Promise.all([...new Set(classLinks.map((l) => l.classId))].map((id) => ClassModel.findById(id)));
      schoolIdsByTeacher.set(t.id, new Set([...hubLinks.map((l) => l.hubId), ...classes.map((c) => c?.schoolId)].filter(Boolean)));
    }));
    const schoolIds = [...new Set([...schoolIdsByTeacher.values()].flatMap((ids) => [...ids]))];
    const hubs = (await Promise.all(schoolIds.map((id) => LearningHubModel.findById(id)))).filter(Boolean);
    const schoolById = new Map(hubs.map((h) => [h.id, { id: h.id, name: h.name, isHomeLearning: Boolean(h.isHomeLearning) }]));
    // Home learning after the named schools.
    const bySchool = (a, b) => Number(a.isHomeLearning) - Number(b.isHomeLearning) || a.name.localeCompare(b.name);

    const educators = teachers
      .map((t) => ({
        id: t.id, name: teacherName(t), email: t.email || null, photo: t.photo || null, status: t.status || "active",
        schools: [...(schoolIdsByTeacher.get(t.id) || [])].map((id) => schoolById.get(id)).filter(Boolean).sort(bySchool),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const schools = [...schoolById.values()]
      .map((school) => ({ ...school, educators: educators.filter((e) => e.schools.some((s) => s.id === school.id)).length }))
      .sort(bySchool);
    const counts = { pending_supervisor: 0, pending_admin: 0, approved: 0, paid: 0, rejected: 0 };
    const amounts = { ...counts };
    for (const claim of claims) {
      counts[claim.status] += 1;
      amounts[claim.status] += claim.amount;
    }
    return { claims, counts, amounts, educators, schools };
  },

  async getAssigned(id, supervisorId) {
    const claim = await ClaimModel.findById(id);
    if (!claim || claim.supervisorId !== supervisorId) fail("Claim not found", 404);
    return claim;
  },

  // A claim together with the course's records as they stand now. The course part is null when
  // the class or course has since been deleted — the claim itself still reads on its own.
  async withCourse(claim) {
    // A claim for mentor sessions has no course — it carries the sessions it was for.
    if (claim.type === "bookings") return { ...claim, course: null, bookings: await bookingsOfClaim(claim.id) };
    // Covered sessions (session-covers/): the sessions it's for, as fixed when claimed.
    if (claim.type === "covers") return { ...claim, course: null, covers: claim.evidence?.covers || [] };
    let course = null;
    try {
      course = await ClaimService.getCourseDetail({ teacherId: claim.teacherId, classId: claim.classId, courseId: claim.courseId, requireLink: false });
    } catch (err) {
      if (err.statusCode !== 404) throw err;
    }
    return { ...claim, course };
  },

  async actorOf(req) {
    const user = await UserModel.findById(req.user.id);
    return { id: req.user.id, name: user?.name || user?.email || "Staff" };
  },

  // The supervisor's decision: approved for the admin to pay, or back to the educator with the
  // reason. `claim` has already been checked as the caller's to decide (see claim.controller.js) —
  // the assigned supervisor, or the workspace stepping in for them.
  async supervisorDecision(claim, { decision, reason }, actor) {
    const { id } = claim;
    if (claim.status !== "pending_supervisor") fail("This claim isn't waiting for a supervisor's review", 409);
    // supervisorId stays the supervisor the claim was sent to; the name is whoever decided.
    const stamp = { supervisorName: actor.name, supervisorDecidedAt: new Date(), liveKey: null };
    const updated = decision === "approve"
      ? await ClaimModel.transition(id, "pending_supervisor", { ...stamp, status: "approved" })
      : await ClaimModel.transition(id, "pending_supervisor", { ...stamp, status: "rejected", rejectedStage: "supervisor", rejectionReason: reason });
    if (!updated) fail("Someone else has just reviewed this claim", 409);
    if (decision !== "approve") await releaseFor(updated);
    if (decision === "approve") await ClaimNotifications.forwarded(updated);
    else await ClaimNotifications.rejected(updated);
    return updated;
  },

  // The admin's own approval — only for a claim from an educator with no supervisor.
  async adminDecision(id, ownerAdminId, { decision, reason }, actor) {
    const claim = await ClaimService.getOwned(id, ownerAdminId);
    if (claim.status !== "pending_admin") fail("This claim isn't waiting for the admin's approval", 409);
    const stamp = { adminId: actor.id, adminName: actor.name, adminDecidedAt: new Date(), liveKey: null };
    const updated = decision === "approve"
      ? await ClaimModel.transition(id, "pending_admin", { ...stamp, status: "approved" })
      : await ClaimModel.transition(id, "pending_admin", { ...stamp, status: "rejected", rejectedStage: "admin", rejectionReason: reason });
    if (!updated) fail("Someone else has just reviewed this claim", 409);
    if (decision !== "approve") await releaseFor(updated);
    if (decision === "approve") await ClaimNotifications.approved(updated);
    else await ClaimNotifications.rejected(updated);
    return updated;
  },

  async markPaid(id, ownerAdminId, { paymentReference, paidAt }, actor) {
    const claim = await ClaimService.getOwned(id, ownerAdminId);
    if (claim.status !== "approved") fail("Only an approved claim can be marked as paid", 409);
    const updated = await ClaimModel.transition(id, "approved", {
      status: "paid",
      paidAt: paidAt ? new Date(paidAt) : new Date(),
      paidBy: actor.id,
      paymentReference: paymentReference || null,
    });
    if (!updated) fail("This claim has already been updated", 409);
    await ClaimNotifications.paid(updated);
    return updated;
  },

  // --- Mentor sessions (modules/mentor-bookings/) ------------------------------------------
  // A mentor's held sessions (completed, or the learner didn't come) earn what Settings →
  // Educator Pay → Mentor bookings set for their length, fixed when booked. They're claimed
  // together, per workspace, with an eTIMS invoice — then reviewed and paid like any claim.
  // Full-time educators don't claim. A declined or withdrawn claim frees its sessions again.

  async myBookingEarnings(teacher) {
    const MentorBookingService = require("../mentor-bookings/mentor-booking.service");
    const rows = isFullTime(teacher) ? [] : await MentorBookingService.unclaimed(teacher.id);
    const learners = new Map((rows.length ? await db("learners").whereIn("id", [...new Set(rows.map((r) => r.learnerId))]).select("id", "firstName", "lastName") : []).map((l) => [l.id, [l.firstName, l.lastName].filter(Boolean).join(" ")]));
    const byOwner = new Map();
    for (const b of rows) {
      if (!byOwner.has(b.ownerAdminId)) byOwner.set(b.ownerAdminId, { ownerAdminId: b.ownerAdminId, count: 0, amount: 0, bookings: [] });
      const group = byOwner.get(b.ownerAdminId);
      group.count += 1;
      group.amount = Math.round((group.amount + b.educatorPay) * 100) / 100;
      group.bookings.push({ id: b.id, date: b.date, startTime: b.startTime, minutes: b.minutes, status: b.status, learnerName: learners.get(b.learnerId) || null, courseName: b.courseName, sessionTitle: b.sessionTitle, educatorPay: b.educatorPay });
    }
    return { fullTime: isFullTime(teacher), groups: [...byOwner.values()] };
  },

  async submitBookingsClaim(teacher, { ownerAdminId, invoiceUrl, invoiceFilename, note }) {
    if (isFullTime(teacher)) fail("Full-time educators don't claim payment for mentor sessions", 403);
    const rows = (await require("../mentor-bookings/mentor-booking.service").unclaimed(teacher.id)).filter((b) => b.ownerAdminId === ownerAdminId);
    if (!rows.length) fail("There are no mentor sessions to claim yet", 409);
    const amount = Math.round(rows.reduce((n, b) => n + b.educatorPay, 0) * 100) / 100;
    const supervisor = await supervisorOf(teacher);
    const dates = rows.map((b) => b.date).sort();
    const claim = await ClaimModel.create({
      ownerAdminId,
      teacherId: teacher.id,
      classId: null,
      courseId: null,
      hubId: null,
      claimNumber: `CLM-${todayStr().replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      teacherName: teacherName(teacher),
      teacherEmail: teacher.email || null,
      teacherPhone: teacher.phone || null,
      courseName: "Mentor sessions",
      className: dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} – ${dates[dates.length - 1]}`,
      hubName: null,
      type: "bookings",
      status: supervisor ? "pending_supervisor" : "pending_admin",
      supervisorId: supervisor?.id || null,
      supervisorName: supervisor?.name || null,
      currency: "KES",
      rateType: "booking",
      rate: Math.round((amount / rows.length) * 100) / 100,
      unitsTotal: rows.length,
      unitsDelivered: rows.length,
      sessionRate: Math.round((amount / rows.length) * 1000) / 1000,
      sessionsTotal: rows.length,
      sessionsDelivered: rows.length,
      courseAmount: amount,
      advanceDeducted: 0,
      amount,
      invoiceUrl,
      invoiceFilename: invoiceFilename || null,
      note: note || null,
      evidence: { bookings: rows.map((b) => ({ id: b.id, date: b.date, startTime: b.startTime, minutes: b.minutes, status: b.status, educatorPay: b.educatorPay })) },
    });
    // Each session is claimed once — a second claim racing this one finds them taken.
    const taken = await db("mentor_bookings").whereIn("id", rows.map((b) => b.id)).whereNull("claimId").update({ claimId: claim.id });
    if (taken !== rows.length) {
      await releaseBookings(claim.id);
      await ClaimModel.deleteIfStatus(claim.id, claim.status);
      fail("Some of these sessions were just claimed. Refresh and try again", 409);
    }
    await ClaimNotifications.submitted(claim);
    return claim;
  },

  // Sessions taught as cover for another educator (modules/session-covers/, 19 Nov 2026) — each
  // pays at the cover educator's own rate (coverPay), claimed together per workspace with an eTIMS
  // invoice like mentor sessions. Full-time educators don't claim.
  async myCoverEarnings(teacher) {
    const rows = isFullTime(teacher) ? [] : await unclaimedCovers(teacher);
    const byOwner = new Map();
    const unpriced = [];
    for (const c of rows) {
      if (!c.pay) { unpriced.push({ id: c.id, date: c.date, courseName: c.courseName }); continue; }
      if (!byOwner.has(c.ownerAdminId)) byOwner.set(c.ownerAdminId, { ownerAdminId: c.ownerAdminId, count: 0, amount: 0, covers: [] });
      const group = byOwner.get(c.ownerAdminId);
      group.count += 1;
      group.amount += c.pay.amount;
      group.covers.push({ id: c.id, date: c.date, startTime: c.startTime, endTime: c.endTime, courseName: c.courseName, className: c.className, originalTeacherName: c.originalTeacherName, rateType: c.pay.rateType, amount: c.pay.amount });
    }
    return { fullTime: isFullTime(teacher), groups: [...byOwner.values()], unpriced };
  },

  async submitCoversClaim(teacher, { ownerAdminId, invoiceUrl, invoiceFilename, note }) {
    if (isFullTime(teacher)) fail("Full-time educators don't claim payment for covered sessions", 403);
    const rows = (await unclaimedCovers(teacher)).filter((c) => c.ownerAdminId === ownerAdminId && c.pay);
    if (!rows.length) fail("There are no covered sessions to claim yet", 409);
    const amount = rows.reduce((n, c) => n + c.pay.amount, 0);
    const supervisor = await supervisorOf(teacher);
    const dates = rows.map((c) => c.date).sort();
    const claim = await ClaimModel.create({
      ownerAdminId,
      teacherId: teacher.id,
      classId: null,
      courseId: null,
      hubId: null,
      claimNumber: `CLM-${todayStr().replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      teacherName: teacherName(teacher),
      teacherEmail: teacher.email || null,
      teacherPhone: teacher.phone || null,
      courseName: "Covered sessions",
      className: dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} – ${dates[dates.length - 1]}`,
      hubName: null,
      type: "covers",
      status: supervisor ? "pending_supervisor" : "pending_admin",
      supervisorId: supervisor?.id || null,
      supervisorName: supervisor?.name || null,
      currency: "KES",
      rateType: rows[0].pay.rateType,
      rate: Math.round((amount / rows.length) * 100) / 100,
      unitsTotal: rows.length,
      unitsDelivered: rows.length,
      sessionRate: Math.round((amount / rows.length) * 1000) / 1000,
      sessionsTotal: rows.length,
      sessionsDelivered: rows.length,
      courseAmount: amount,
      advanceDeducted: 0,
      amount,
      invoiceUrl,
      invoiceFilename: invoiceFilename || null,
      note: note || null,
      evidence: { covers: rows.map((c) => ({ id: c.id, date: c.date, startTime: c.startTime, endTime: c.endTime, courseName: c.courseName, className: c.className, originalTeacherName: c.originalTeacherName, rateType: c.pay.rateType, amount: c.pay.amount })) },
    });
    // Each covered session is claimed once — a second claim racing this one finds them taken.
    let taken = 0;
    for (const c of rows) taken += await db("session_covers").where({ id: c.id }).whereNull("claimId").update({ claimId: claim.id, educatorPay: c.pay.amount });
    if (taken !== rows.length) {
      await releaseCovers(claim.id);
      await ClaimModel.deleteIfStatus(claim.id, claim.status);
      fail("Some of these sessions were just claimed. Refresh and try again", 409);
    }
    await ClaimNotifications.submitted(claim);
    return claim;
  },

  // --- "Ready to claim" notices (nightly, npm run educators:stats) ---------------------------
  // Each part-time educator hears when a module of theirs (or a course claimed whole) is fully
  // delivered and its payment can be requested — once for each set of sessions waiting, and only
  // for ones delivered in the last READY_NOTICE_DAYS (an old course never claimed stays quiet).
  async notifyReadyUnits({ now = new Date() } = {}) {
    const READY_NOTICE_DAYS = 14;
    const since = new Date(now.getTime() - READY_NOTICE_DAYS * DAY_MS).toISOString().slice(0, 10);
    const teacherIds = [...new Set((await db("class_course_teacher_links").distinct("teacherId")).map((r) => r.teacherId))];
    let sent = 0;
    for (const teacherId of teacherIds) {
      try {
        const teacher = await TeacherModel.findById(teacherId);
        if (!teacher?.email || isFullTime(teacher) || ["removed", "inactive"].includes(teacher.status)) continue;
        const user = await UserModel.findByEmail(teacher.email);
        if (!user) continue;
        const { courses } = await ClaimService.listMyCourses(teacher);
        for (const course of courses) {
          for (const unit of course.units || []) {
            if (!unit.canRequestFull || !unit.lastDeliveredOn || unit.lastDeliveredOn < since) continue;
            const sessionsKey = crypto.createHash("sha1").update([...unit.claimSessionIds].sort().join(",")).digest("hex").slice(0, 12);
            const name = unit.whole ? course.courseName : Rules.moduleLabel(unit);
            await ClaimNotifications.ready({
              userId: user.id,
              classId: course.classId,
              courseId: course.courseId,
              unitKey: unit.key,
              title: unit.whole ? "A course is ready to claim" : "A module is ready to claim",
              message: unit.whole
                ? `${course.courseName}${course.className ? ` (${course.className})` : ""} is fully delivered. You can request its payment.`
                : `${name} of ${course.courseName}${course.className ? ` (${course.className})` : ""} is fully delivered. You can request its payment.`,
              dedupeKey: `claim_ready:${teacherId}|${course.classId}|${course.courseId}|${unit.key}|${sessionsKey}`,
            });
            sent += 1;
          }
        }
      } catch (err) {
        console.error(`[claims] ready notices for educator ${teacherId} failed:`, err.message);
      }
    }
    return { educators: teacherIds.length, checked: sent };
  },

  // --- Rates --------------------------------------------------------------------------------

  getSettings(ownerAdminId) {
    return ClaimSettingsModel.get(ownerAdminId);
  },

  saveSettings(ownerAdminId, data) {
    return ClaimSettingsModel.save(ownerAdminId, data);
  },
};

module.exports = ClaimService;
module.exports._internal = { buildFigures, rateTypesOf, requiredCoverage: Rules.requiredCoverage };
