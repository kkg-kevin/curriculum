const db = require("../../config/db");
const QaModel = require("./qa.model");
const QaNotifications = require("./qa.notifications");
const UsageService = require("../usage/usage.service");
const {
  contextOf, isReviewerKind, teacherName, reviewableTeacherIds, assertReviewable, hubsOfTeacher, reviewerOptions, canSeeVisit, canWorkOnVisit,
} = require("./qa.access");
const { todayInKenya, addDays, occurrenceDates } = require("../checkins/checkin.dates");
const {
  normaliseTemplate, templateProblems, scoreReview, reviewProblems, cleanAnswers, visitState, hasContent,
  daysBetween, needsVisit, reviewerState, weakestSection, NEEDS_VISIT_DAYS,
} = require("./qa.rules");
const { GENERATE_AHEAD_DAYS, NOTICE_DAYS, DEFAULT_SCALE } = require("./qa.constants");

// Quality assurance — a supervisor (or an admin) visits an educator and reviews how they teach.
// See the 20261029100000 migration for the tables, qa.access.js for who sees what.
//
//   A template lists what is checked. Anyone who reviews can make one; it belongs to the whole
//   workspace, and only its maker (or an admin) changes it. A visit keeps its own copy of the
//   template from the moment its review is started.
//
//   Visits come from a schedule — one educator, how often, from when, announced or a surprise — put
//   on the calendar ahead of time (GENERATE_AHEAD_DAYS, and always the next one) from `generateFrom`,
//   keyed (scheduleId, occurrenceDate) so generating again never makes a second copy; or they're
//   planned one at a time. An announced visit is shown to the educator and their hub beforehand
//   (and the educator is told NOTICE_DAYS ahead); a surprise one isn't, until its report is in.
//
//   On the day the reviewer is told it's due. The review — an answer per item, the strengths, the
//   areas to improve, any overall remarks — can be kept and finished later, then sent; sending works
//   out the score and tells the educator, who can reply. A sent report can still be corrected.

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const problemsError = (problems) => Object.assign(new Error(problems[0]), { statusCode: 400, errors: problems.map((message) => ({ message })) });

function requireReviewer(ctx) {
  if (!isReviewerKind(ctx)) fail("Only a supervisor or an admin can do this", 403);
  if (!ctx.ownerAdminId) fail("Your account isn't part of a workspace yet", 403);
}

// ---- Names ----

async function teachersById(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = await db("teachers").whereIn("id", unique).select("id", "firstName", "lastName", "email", "photo", "supervisorId", "status");
  return new Map(rows.map((r) => [r.id, r]));
}
async function namesFrom(table, ids, column = "name") {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = await db(table).whereIn("id", unique).select("id", column, ...(table === "users" ? ["email"] : []));
  return new Map(rows.map((r) => [r.id, r[column] || r.email || null]));
}

// ---- Templates ----

const canEditTemplate = (ctx, template) => ctx.kind === "admin" || template.createdBy === ctx.userId;

async function loadTemplate(ctx, id) {
  const template = await QaModel.findTemplate(id);
  if (!template || template.ownerAdminId !== ctx.ownerAdminId) fail("Template not found", 404);
  return template;
}

// A template ready to answer — the visit's own copy once started, the template as it is until then.
const templateBody = (t) => ({ name: t.name, description: t.description || null, scale: t.scale || [], sections: t.sections || [] });

async function usableTemplate(ctx, templateId) {
  const template = await loadTemplate(ctx, templateId);
  if (template.status !== "active") fail(`"${template.name}" is archived — choose another template, or bring it back first`, 409);
  return template;
}

// ---- Educators, hubs and reviewers ----

async function hubsOfTeachers(teacherIds, ownerAdminId) {
  const map = new Map(teacherIds.map((id) => [id, new Set()]));
  if (!teacherIds.length) return new Map();
  const [links, teaching] = await Promise.all([
    db("teacher_hub_links").whereIn("teacherId", teacherIds).select("teacherId", "hubId"),
    db("class_course_teacher_links as l").join("classes as c", "c.id", "l.classId").whereIn("l.teacherId", teacherIds).select("l.teacherId", "c.schoolId as hubId"),
  ]);
  for (const r of [...links, ...teaching]) if (r.hubId) map.get(r.teacherId)?.add(r.hubId);
  const hubIds = [...new Set([...map.values()].flatMap((s) => [...s]))];
  const hubs = hubIds.length ? await db("learning_hubs").whereIn("id", hubIds).where({ ownerAdminId }).select("id", "name") : [];
  const byId = new Map(hubs.map((h) => [h.id, h]));
  return new Map([...map.entries()].map(([id, set]) => [id, [...set].map((h) => byId.get(h)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name))]));
}

async function checkHub(ctx, teacherId, hubId) {
  if (!hubId) return null;
  const hubs = await hubsOfTeacher(teacherId, ctx.ownerAdminId);
  if (!hubs.some((h) => h.id === hubId)) fail("Choose one of the hubs this educator works at");
  return hubId;
}

// Who reviews: a supervisor always reviews themselves; an admin picks an admin or supervisor of the
// workspace — by default the educator's own supervisor.
async function resolveReviewer(ctx, reviewerId, teacher) {
  if (ctx.kind === "supervisor") return ctx.userId;
  const options = await reviewerOptions(ctx);
  const chosen = reviewerId || (options.some((o) => o.id === teacher.supervisorId) ? teacher.supervisorId : null);
  if (!chosen) fail("Choose who does the visit");
  if (!options.some((o) => o.id === chosen)) fail("The reviewer must be an admin or a supervisor of this workspace");
  return chosen;
}

async function teacherOf(teacherId) {
  const teacher = (await teachersById([teacherId])).get(teacherId);
  if (!teacher) fail("Educator not found", 404);
  return teacher;
}

// ---- Generating visits, and the notices ----

function visitRowsFor(schedule, from, today) {
  const until = addDays(today, GENERATE_AHEAD_DAYS);
  return occurrenceDates(schedule, until, { from }).map((date) => ({
    ownerAdminId: schedule.ownerAdminId,
    scheduleId: schedule.id,
    occurrenceDate: date,
    scheduledDate: date,
    teacherId: schedule.teacherId,
    hubId: schedule.hubId || null,
    templateId: schedule.templateId,
    reviewerId: schedule.reviewerId,
    visitType: schedule.visitType,
    status: "open",
  }));
}

// A schedule's visits still ahead, not started: safe to rewrite or remove.
const untouchedUpcoming = (connection, scheduleId, today) => connection("qa_visits")
  .where({ scheduleId, status: "open" }).whereNull("startedAt").where("scheduledDate", ">", today);

async function generateAll(ownerAdminId = null, today = todayInKenya()) {
  const schedules = await QaModel.activeSchedules(ownerAdminId);
  for (const schedule of schedules) await QaModel.insertVisitsIgnoringExisting(visitRowsFor(schedule, schedule.generateFrom, today));
  return schedules.length;
}

// Tells educators about announced visits in the next NOTICE_DAYS (once per date), and reviewers
// about visits due today. Keyed, so repeats send nothing new.
async function sendNotices(ownerAdminId = null, today = todayInKenya()) {
  let announced = db("qa_visits").where({ status: "open", visitType: "announced" })
    .where("scheduledDate", ">=", today).where("scheduledDate", "<=", addDays(today, NOTICE_DAYS))
    .where((w) => w.whereNull("noticeSentFor").orWhereRaw("noticeSentFor <> scheduledDate"));
  let due = db("qa_visits").where({ status: "open", scheduledDate: today });
  if (ownerAdminId) { announced = announced.where({ ownerAdminId }); due = due.where({ ownerAdminId }); }
  const [toAnnounce, dueToday] = await Promise.all([announced, due]);
  const [teachers, reviewers, hubs] = await Promise.all([
    teachersById([...toAnnounce, ...dueToday].map((v) => v.teacherId)),
    namesFrom("users", toAnnounce.map((v) => v.reviewerId)),
    namesFrom("learning_hubs", toAnnounce.map((v) => v.hubId)),
  ]);
  for (const visit of toAnnounce) {
    await QaNotifications.announced(visit, teachers.get(visit.teacherId), reviewers.get(visit.reviewerId) || "Your supervisor", hubs.get(visit.hubId) || null);
    await db("qa_visits").where({ id: visit.id }).update({ noticeSentFor: visit.scheduledDate });
  }
  for (const visit of dueToday) await QaNotifications.due(visit, teacherName(teachers.get(visit.teacherId)));
  return { announced: toAnnounce.length, due: dueToday.length };
}

// The page-load version of the cron job, for one workspace — at most once every few minutes.
const lastRun = new Map();
async function keepCurrent(ownerAdminId) {
  if (!ownerAdminId) return;
  const last = lastRun.get(ownerAdminId) || 0;
  if (Date.now() - last < 5 * 60 * 1000) return;
  lastRun.set(ownerAdminId, Date.now());
  try {
    await generateAll(ownerAdminId);
    await sendNotices(ownerAdminId);
  } catch (err) {
    lastRun.delete(ownerAdminId);
    console.error("[qa] could not bring visits up to date:", err.message);
  }
}

// ---- Views ----

async function decorateVisits(rows, today, ctx) {
  const reviewerKind = isReviewerKind(ctx);
  const [teachers, hubs, reviewers, templates] = await Promise.all([
    teachersById(rows.map((v) => v.teacherId)),
    namesFrom("learning_hubs", rows.map((v) => v.hubId)),
    namesFrom("users", rows.map((v) => v.reviewerId)),
    namesFrom("qa_templates", rows.filter((v) => !v.template).map((v) => v.templateId)),
  ]);
  return rows.map((v) => {
    const teacher = teachers.get(v.teacherId);
    const submitted = v.status === "submitted";
    return {
      id: v.id,
      scheduleId: v.scheduleId,
      scheduledDate: v.scheduledDate,
      teacherId: v.teacherId,
      teacherName: teacherName(teacher),
      teacherPhoto: teacher?.photo || null,
      hubId: v.hubId,
      hubName: hubs.get(v.hubId) || null,
      reviewerId: v.reviewerId,
      reviewerName: reviewers.get(v.reviewerId) || null,
      visitType: v.visitType,
      status: v.status,
      state: visitState(v, today),
      // Reviewers read overdue / due today apart, and when the reviewer was last nudged (1 Dec 2026).
      ...(reviewerKind ? {
        reviewerState: reviewerState(v, today),
        daysLate: v.status === "open" && v.scheduledDate < today ? daysBetween(v.scheduledDate, today) : 0,
        reviewerRemindedAt: v.reviewerRemindedAt || null,
      } : {}),
      templateId: v.templateId,
      templateName: v.template?.name || templates.get(v.templateId) || null,
      // A review being written isn't shown to the people visited.
      started: reviewerKind ? Boolean(v.startedAt) : undefined,
      score: submitted ? v.score : null,
      submittedAt: submitted ? v.submittedAt : null,
      hasReply: submitted && ctx.kind !== "hub" ? Boolean(v.reply) : undefined,
    };
  });
}

// The visits this person may list, as a filter to put on a query (a function, not a query: an
// awaited Knex query would run).
async function visibleFilter(ctx) {
  const shownToVisited = (w) => w.where({ status: "submitted" }).orWhere((x) => x.where({ status: "open", visitType: "announced" }));
  if (ctx.kind === "admin") return (q) => q.where({ ownerAdminId: ctx.ownerAdminId });
  if (ctx.kind === "supervisor") {
    const mine = await reviewableTeacherIds(ctx);
    return (q) => q.where({ ownerAdminId: ctx.ownerAdminId }).where((w) => w.where({ reviewerId: ctx.userId }).orWhereIn("teacherId", mine.length ? mine : ["__none__"]));
  }
  if (ctx.kind === "educator") return (q) => q.where({ teacherId: ctx.teacherId }).where(shownToVisited);
  return (q) => q.where({ hubId: ctx.hubId }).where(shownToVisited);
}

async function loadVisit(ctx, id, { forUpdate = false, connection = db } = {}) {
  const visit = await QaModel.findVisit(id, connection, forUpdate);
  const teacher = visit ? (await teachersById([visit.teacherId])).get(visit.teacherId) : null;
  if (!visit || !canSeeVisit(ctx, visit, teacher)) fail("Visit not found", 404);
  return { visit, teacher };
}

// ---- Schedules ----

async function decorateSchedules(rows) {
  const [teachers, hubs, reviewers, templates] = await Promise.all([
    teachersById(rows.map((s) => s.teacherId)),
    namesFrom("learning_hubs", rows.map((s) => s.hubId)),
    namesFrom("users", rows.map((s) => s.reviewerId)),
    namesFrom("qa_templates", rows.map((s) => s.templateId)),
  ]);
  return rows.map((s) => ({
    id: s.id, teacherId: s.teacherId, teacherName: teacherName(teachers.get(s.teacherId)), hubId: s.hubId, hubName: hubs.get(s.hubId) || null,
    templateId: s.templateId, templateName: templates.get(s.templateId) || null, reviewerId: s.reviewerId, reviewerName: reviewers.get(s.reviewerId) || null,
    frequency: s.frequency, visitType: s.visitType, startDate: s.startDate, endDate: s.endDate, status: s.status, createdAt: s.createdAt,
  }));
}

async function loadSchedule(ctx, id) {
  const schedule = await QaModel.findSchedule(id);
  if (!schedule || schedule.ownerAdminId !== ctx.ownerAdminId) fail("Schedule not found", 404);
  if (ctx.kind === "supervisor" && schedule.reviewerId !== ctx.userId && !(await reviewableTeacherIds(ctx)).includes(schedule.teacherId)) fail("Schedule not found", 404);
  return schedule;
}

// The Kenyan calendar date of a moment (for "reminded today").
const todayInKenyaOf = (moment) => new Date(new Date(moment).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);

// Runs `work` for each educator in turn and reports each one: done, or why not — one educator's
// problem never stops the rest.
async function bulkEach(req, teacherIds, work) {
  const ctx = contextOf(req);
  requireReviewer(ctx);
  const names = await teachersById(teacherIds);
  const results = [];
  for (const teacherId of [...new Set(teacherIds)]) {
    const name = teacherName(names.get(teacherId));
    try {
      results.push({ teacherId, name, ok: true, ...(await work(teacherId)) });
    } catch (err) {
      if (!err.statusCode || err.statusCode >= 500) console.error(`[qa] planning for ${teacherId}:`, err.message);
      const message = err.message === "Choose who does the visit" ? "Has no supervisor — choose who does the visit" : err.message;
      results.push({ teacherId, name, ok: false, error: message || "Couldn't be planned" });
    }
  }
  return { results, done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}

const QaService = {
  contextOf,
  keepCurrent,
  generateAll,
  sendNotices,

  // ---- Templates ----

  async listTemplates(req, { status } = {}) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const rows = await QaModel.listTemplates({ ownerAdminId: ctx.ownerAdminId, status: status || undefined });
    const ids = rows.map((t) => t.id);
    const [visitCounts, scheduleCounts, makers] = await Promise.all([
      ids.length ? db("qa_visits").whereIn("templateId", ids).whereNot({ status: "cancelled" }).select("templateId").count({ n: "*" }).groupBy("templateId") : [],
      ids.length ? db("qa_schedules").whereIn("templateId", ids).where({ status: "active" }).select("templateId").count({ n: "*" }).groupBy("templateId") : [],
      namesFrom("users", rows.map((t) => t.createdBy)),
    ]);
    const visits = new Map(visitCounts.map((r) => [r.templateId, Number(r.n)]));
    const schedules = new Map(scheduleCounts.map((r) => [r.templateId, Number(r.n)]));
    return rows.map((t) => ({
      id: t.id, name: t.name, description: t.description, status: t.status,
      sectionCount: t.sections.length, itemCount: t.sections.reduce((n, s) => n + (s.criteria?.length || 0), 0),
      createdByName: makers.get(t.createdBy) || null, updatedAt: t.updatedAt,
      visits: visits.get(t.id) || 0, schedules: schedules.get(t.id) || 0, canEdit: canEditTemplate(ctx, t),
    }));
  },

  async getTemplate(req, id) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const t = await loadTemplate(ctx, id);
    return { id: t.id, ...templateBody(t), status: t.status, canEdit: canEditTemplate(ctx, t) };
  },

  // A new template starts from the default rubric scale when none is given.
  async createTemplate(req, data) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const template = normaliseTemplate({ ...data, scale: data.scale?.length ? data.scale : DEFAULT_SCALE });
    const problems = templateProblems(template);
    if (problems.length) throw problemsError(problems);
    const created = await QaModel.createTemplate({ ...template, ownerAdminId: ctx.ownerAdminId, status: "active", createdBy: ctx.userId, updatedBy: ctx.userId });
    return this.getTemplate(req, created.id);
  },

  // Changing a template changes the visits not started yet; reports already begun keep their copy.
  async updateTemplate(req, id, data) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const before = await loadTemplate(ctx, id);
    if (!canEditTemplate(ctx, before)) fail("Only the person who made this template (or an admin) can change it", 403);
    const template = normaliseTemplate(data);
    const problems = templateProblems(template);
    if (problems.length) throw problemsError(problems);
    await QaModel.updateTemplate(id, { ...template, updatedBy: ctx.userId });
    return this.getTemplate(req, id);
  },

  async setTemplateStatus(req, id, status) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const template = await loadTemplate(ctx, id);
    if (!canEditTemplate(ctx, template)) fail("Only the person who made this template (or an admin) can archive it", 403);
    await QaModel.updateTemplate(id, { status, updatedBy: ctx.userId });
    return this.getTemplate(req, id);
  },

  // Refused while any visit or schedule uses it (UsageService) — archive it instead.
  async deleteTemplate(req, res, id) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const template = await loadTemplate(ctx, id);
    if (!canEditTemplate(ctx, template)) fail("Only the person who made this template (or an admin) can delete it", 403);
    if (await UsageService.guardDelete(req, res, "qaTemplate", id, "This template")) return null;
    await QaModel.deleteTemplate(id);
    return { deleted: true };
  },

  // ---- Who can be visited, where, and by whom ----

  // The educators this person reviews, each with their hubs, supervisor, last report and next visit.
  async listEducators(req) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    await keepCurrent(ctx.ownerAdminId);
    const ids = await reviewableTeacherIds(ctx);
    if (!ids.length) return [];
    const today = todayInKenya();
    const [teachers, hubs, visits, schedules] = await Promise.all([
      teachersById(ids),
      hubsOfTeachers(ids, ctx.ownerAdminId),
      db("qa_visits").whereIn("teacherId", ids).where({ ownerAdminId: ctx.ownerAdminId }).whereNot({ status: "cancelled" })
        .select("id", "teacherId", "status", "scheduledDate", "score", "visitType").orderBy("scheduledDate", "asc"),
      db("qa_schedules").whereIn("teacherId", ids).where({ ownerAdminId: ctx.ownerAdminId, status: "active" }).orderBy("createdAt", "desc"),
    ]);
    const decoratedSchedules = await decorateSchedules(schedules);
    const supervisors = await namesFrom("users", [...teachers.values()].map((t) => t.supervisorId));
    return ids.map((id) => {
      const t = teachers.get(id);
      if (!t) return null;
      const mine = visits.filter((v) => v.teacherId === id);
      const reports = mine.filter((v) => v.status === "submitted");
      const last = reports[reports.length - 1] || null;
      const previous = reports[reports.length - 2] || null;
      const next = mine.find((v) => v.status === "open" && v.scheduledDate >= today) || null;
      const due = mine.filter((v) => v.status === "open" && v.scheduledDate <= today).length;
      const regular = decoratedSchedules.find((s) => s.teacherId === id) || null;
      return {
        // The table's columns (1 Dec 2026): how long since the last report, the change from the one
        // before, whether a visit is needed, and their regular visits.
        daysSinceReport: last ? daysBetween(last.scheduledDate, today) : null,
        trend: last?.score != null && previous?.score != null ? Math.round((Number(last.score) - Number(previous.score)) * 10) / 10 : null,
        needsVisit: needsVisit({ lastReportDate: last?.scheduledDate || null, hasOpenVisit: mine.some((v) => v.status === "open") }, today),
        regular: regular ? { id: regular.id, frequency: regular.frequency, visitType: regular.visitType, reviewerName: regular.reviewerName, hubId: regular.hubId, templateId: regular.templateId, reviewerId: regular.reviewerId, startDate: regular.startDate, teacherId: regular.teacherId, status: regular.status } : null,
        id, name: teacherName(t), email: t.email || null, photo: t.photo || null, status: t.status || "active",
        supervisorId: t.supervisorId || null, supervisorName: supervisors.get(t.supervisorId) || null,
        hubs: hubs.get(id) || [],
        reports: reports.length,
        averageScore: reports.length && reports.some((v) => v.score != null)
          ? Math.round((reports.filter((v) => v.score != null).reduce((n, v) => n + Number(v.score), 0) / reports.filter((v) => v.score != null).length) * 10) / 10
          : null,
        lastReport: last ? { id: last.id, date: last.scheduledDate, score: last.score == null ? null : Number(last.score) } : null,
        nextVisit: next ? { id: next.id, date: next.scheduledDate, visitType: next.visitType } : null,
        due,
      };
    }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  },

  // An educator's timetable and what's coming up, to plan a visit around (the Plan a visit form):
  //   weekly    their classes each week (a slot naming them, or naming nobody on a course they
  //             teach — the same rule as their profile's hours), with hub, class, course and room
  //   available the hours they've said they're free (teacher_availability_slots)
  //   upcoming  the next `days` days: each class session (cancelled ones left out, moved ones on
  //             their new day), other QA visits, and mentor sessions booked with them
  async educatorSchedule(req, teacherId, { days = 28 } = {}) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    await assertReviewable(ctx, teacherId);
    const uniq = (list) => [...new Set(list.filter(Boolean))];
    const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const links = await db("class_course_teacher_links").where({ teacherId });
    const linkKeys = new Set(links.map((l) => `${l.classId}|${l.courseId}`));
    const own = await db("timetable_slots").where({ teacherId });
    const open = links.length ? (await db("timetable_slots").whereIn("classId", uniq(links.map((l) => l.classId))).whereNull("teacherId")).filter((sl) => linkKeys.has(`${sl.classId}|${sl.courseId}`)) : [];
    const slots = [...own, ...open];
    const classIds = uniq(slots.map((sl) => sl.classId));
    const classes = classIds.length ? await db("classes").whereIn("id", classIds).select("id", "gradeName", "streamName", "schoolId", "status") : [];
    const classById = new Map(classes.map((c) => [c.id, c]));
    const hubIds = uniq(classes.map((c) => c.schoolId));
    const hubs = hubIds.length ? await db("learning_hubs").whereIn("id", hubIds).where({ ownerAdminId: ctx.ownerAdminId }).select("id", "name") : [];
    const hubById = new Map(hubs.map((h) => [h.id, h.name]));
    const courseIds = uniq(slots.map((sl) => sl.courseId));
    const courses = courseIds.length ? await db("courses").whereIn("id", courseIds).select("id", "name") : [];
    const courseById = new Map(courses.map((c) => [c.id, c.name]));
    const roomIds = uniq(slots.map((sl) => sl.roomId));
    const rooms = roomIds.length ? await db("rooms").whereIn("id", roomIds).select("id", "name") : [];
    const roomById = new Map(rooms.map((r) => [r.id, r.name]));
    const className = (c) => [c?.gradeName, c?.streamName].filter(Boolean).join(" ") || "Class";

    const weekly = slots
      .filter((sl) => classById.get(sl.classId)?.status !== "inactive" && hubById.has(classById.get(sl.classId)?.schoolId))
      .map((sl) => {
        const c = classById.get(sl.classId);
        return {
          id: sl.id, classId: sl.classId, courseId: sl.courseId, dayOfWeek: sl.dayOfWeek,
          startTime: String(sl.startTime).slice(0, 5), endTime: String(sl.endTime).slice(0, 5),
          className: className(c), courseName: courseById.get(sl.courseId) || null,
          hubId: c.schoolId, hubName: hubById.get(c.schoolId) || null, roomName: roomById.get(sl.roomId) || null,
        };
      })
      .sort((a, b) => ((DAYS.indexOf(a.dayOfWeek) + 6) % 7) - ((DAYS.indexOf(b.dayOfWeek) + 6) % 7) || a.startTime.localeCompare(b.startTime));

    const available = (await db("teacher_availability_slots").where({ teacherId }))
      .map((a) => ({ dayOfWeek: a.dayOfWeek, startTime: String(a.startTime).slice(0, 5), endTime: String(a.endTime).slice(0, 5) }))
      .sort((a, b) => ((DAYS.indexOf(a.dayOfWeek) + 6) % 7) - ((DAYS.indexOf(b.dayOfWeek) + 6) % 7) || a.startTime.localeCompare(b.startTime));

    // The next few weeks, by the calendar engine itself (TimetableService.resolveCalendar: term
    // breaks, each course's start date and its number of sessions, sessions shifted, merged or
    // moved) — so a course that has finished, or a class on a break, shows nothing.
    const TimetableService = require("../timetable/timetable.service");
    const from = todayInKenya();
    const span = Math.min(Math.max(Number(days) || 28, 7), 90);
    const to = addDays(from, span - 1);
    const lookAhead = addDays(from, 89);
    const theirs = (e) => e.teacherId ? e.teacherId === teacherId : linkKeys.has(`${e.classId}|${e.courseId}`);
    const calendar = (await Promise.all(classIds.map((classId) => TimetableService.resolveCalendar({ classId, from, to: lookAhead })
      .then((r) => r.events).catch(() => [])))).flat().filter(theirs);
    const upcoming = [];
    const seen = new Set();
    for (const e of calendar) {
      if (e.date > to) continue;
      const key = `${e.date}|${e.classId}|${e.courseId}|${e.startTime}`;
      const w = weekly.find((x) => x.classId === e.classId && x.courseId === e.courseId);
      const c = classById.get(e.classId);
      if (seen.has(key)) {
        const row = upcoming.find((u) => u.key === key);
        if (row && e.sessionOrder != null) row.sessions.push(e.sessionNumber ?? e.sessionOrder);
        continue;
      }
      seen.add(key);
      upcoming.push({
        key, kind: "class", date: e.date, startTime: String(e.startTime).slice(0, 5), endTime: String(e.endTime).slice(0, 5),
        title: `${courseById.get(e.courseId) || "Class"} · ${className(c)}${e.moved ? " (moved)" : ""}`,
        sessions: e.sessionOrder != null ? [e.sessionNumber ?? e.sessionOrder] : [], sessionTitle: e.sessionTitle || null, moduleName: e.moduleName || null,
        hubId: c?.schoolId || w?.hubId || null, hubName: hubById.get(c?.schoolId) || w?.hubName || null, roomName: e.room || w?.roomName || null,
      });
    }
    // Their week: only courses still running in the next three months.
    const running = new Set(calendar.map((e) => `${e.classId}|${e.courseId}`));
    const finished = weekly.filter((w) => !running.has(`${w.classId}|${w.courseId}`)).length;
    weekly.splice(0, weekly.length, ...weekly.filter((w) => running.has(`${w.classId}|${w.courseId}`)));
    const visits = await db("qa_visits").where({ teacherId, ownerAdminId: ctx.ownerAdminId, status: "open" }).whereBetween("scheduledDate", [from, to]).select("id", "scheduledDate", "visitType", "reviewerId", "hubId");
    const reviewerNames = await namesFrom("users", visits.map((v) => v.reviewerId));
    for (const v of visits) {
      // A surprise visit stays a surprise — but whoever plans visits for this educator already sees it.
      upcoming.push({ kind: "qa", date: dayKey(v.scheduledDate), title: `QA visit${v.visitType === "surprise" ? " (surprise)" : ""}${reviewerNames.get(v.reviewerId) ? ` · ${reviewerNames.get(v.reviewerId)}` : ""}`, hubId: v.hubId || null, hubName: hubById.get(v.hubId) || null, visitId: v.id });
    }
    const bookings = await db("mentor_bookings").where({ teacherId }).whereIn("status", ["held", "confirmed"]).whereBetween("date", [from, to]).select("date", "startTime", "endTime", "mode", "hubName", "courseName");
    for (const b of bookings) {
      upcoming.push({ kind: "mentor", date: dayKey(b.date), startTime: String(b.startTime).slice(0, 5), endTime: String(b.endTime).slice(0, 5), title: `Mentor session${b.courseName ? ` · ${b.courseName}` : ""}`, hubName: b.mode === "online" ? "Online" : b.hubName || null });
    }
    upcoming.sort((a, b) => a.date.localeCompare(b.date) || String(a.startTime || "").localeCompare(String(b.startTime || "")));
    return { from, to, weekly, available, upcoming, finished };
  },

  async reviewers(req) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    return reviewerOptions(ctx);
  },

  // ---- Schedules ----

  async listSchedules(req, { status, teacherId } = {}) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    let q = db("qa_schedules").where({ ownerAdminId: ctx.ownerAdminId });
    if (ctx.kind === "supervisor") {
      const mine = await reviewableTeacherIds(ctx);
      q = q.where((w) => w.where({ reviewerId: ctx.userId }).orWhereIn("teacherId", mine.length ? mine : ["__none__"]));
    }
    if (status) q = q.where({ status });
    if (teacherId) q = q.where({ teacherId });
    return decorateSchedules(await q.orderBy("createdAt", "desc"));
  },

  async createSchedule(req, data) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    await assertReviewable(ctx, data.teacherId);
    const teacher = await teacherOf(data.teacherId);
    const hubId = await checkHub(ctx, data.teacherId, data.hubId);
    await usableTemplate(ctx, data.templateId);
    const reviewerId = await resolveReviewer(ctx, data.reviewerId, teacher);
    const today = todayInKenya();
    let schedule;
    await QaModel.transaction(async (trx) => {
      schedule = await QaModel.createSchedule({
        ownerAdminId: ctx.ownerAdminId, teacherId: data.teacherId, hubId, templateId: data.templateId, reviewerId,
        frequency: data.frequency, visitType: data.visitType, startDate: data.startDate,
        generateFrom: data.startDate > today ? data.startDate : today, status: "active", createdBy: ctx.userId, updatedBy: ctx.userId,
      }, trx);
      await QaModel.insertVisitsIgnoringExisting(visitRowsFor(schedule, schedule.generateFrom, today), trx);
    });
    await sendNotices(ctx.ownerAdminId);
    return (await decorateSchedules([await QaModel.findSchedule(schedule.id)]))[0];
  },

  // The upcoming visits not started yet follow the change; a new frequency or first date replaces
  // them with a new set. Visits begun, and past ones, keep their own record.
  async updateSchedule(req, id, data) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const before = await loadSchedule(ctx, id);
    if (before.status !== "active") fail("This schedule has ended — set up a new one instead", 409);
    if (data.teacherId !== before.teacherId) fail("A schedule stays with its educator — end it and set up a new one for someone else", 409);
    const teacher = await teacherOf(before.teacherId);
    const hubId = await checkHub(ctx, before.teacherId, data.hubId);
    if (data.templateId !== before.templateId) await usableTemplate(ctx, data.templateId);
    const reviewerId = await resolveReviewer(ctx, data.reviewerId, teacher);
    const today = todayInKenya();
    const timingChanged = data.frequency !== before.frequency || data.startDate !== before.startDate;
    await QaModel.transaction(async (trx) => {
      const schedule = await QaModel.updateSchedule(id, {
        hubId, templateId: data.templateId, reviewerId, frequency: data.frequency, visitType: data.visitType, startDate: data.startDate, updatedBy: ctx.userId,
        ...(timingChanged ? { generateFrom: data.startDate > today ? data.startDate : today } : {}),
      }, trx);
      if (timingChanged) {
        await untouchedUpcoming(trx, id, today).del();
        await QaModel.insertVisitsIgnoringExisting(visitRowsFor(schedule, schedule.generateFrom, today), trx);
      } else {
        await untouchedUpcoming(trx, id, today).update({ hubId, templateId: data.templateId, reviewerId, visitType: data.visitType, updatedAt: new Date() });
      }
    });
    await sendNotices(ctx.ownerAdminId);
    return (await decorateSchedules([await QaModel.findSchedule(id)]))[0];
  },

  async endSchedule(req, id) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const schedule = await loadSchedule(ctx, id);
    if (schedule.status !== "active") fail("This schedule has already ended", 409);
    const today = todayInKenya();
    let removed = 0;
    await QaModel.transaction(async (trx) => {
      await QaModel.updateSchedule(id, { status: "ended", endDate: today < schedule.startDate ? schedule.startDate : today, updatedBy: ctx.userId }, trx);
      removed = await untouchedUpcoming(trx, id, today).del();
    });
    return { ended: true, removedVisits: removed };
  },

  // ---- Visits ----

  async listVisits(req, filters) {
    const ctx = contextOf(req);
    const today = todayInKenya();
    const empty = { visits: [], total: 0, page: filters.page, limit: filters.limit, counts: {}, today };
    if ((ctx.kind === "hub" && !ctx.hubId) || (ctx.kind === "educator" && !ctx.teacherId) || (isReviewerKind(ctx) && !ctx.ownerAdminId)) return empty;
    if (ctx.kind === "educator") {
      for (const owner of await db("qa_visits").where({ teacherId: ctx.teacherId }).distinct("ownerAdminId").pluck("ownerAdminId")) await keepCurrent(owner);
    } else {
      await keepCurrent(ctx.ownerAdminId);
    }
    let q = (await visibleFilter(ctx))(QaModel.visitsQuery());
    if (filters.teacherId) q = q.where({ teacherId: filters.teacherId });
    if (filters.hubId && ctx.kind !== "hub") q = q.where({ hubId: filters.hubId });
    // The calendar asks for a date range (1 Dec 2026).
    if (filters.from) q = q.where("scheduledDate", ">=", filters.from);
    if (filters.to) q = q.where("scheduledDate", "<=", filters.to);

    const views = {
      due: (x) => x.where({ status: "open" }).where("scheduledDate", "<=", today),
      upcoming: (x) => x.where({ status: "open" }).where("scheduledDate", ">", today),
      submitted: (x) => x.where({ status: "submitted" }),
      cancelled: (x) => x.where({ status: "cancelled" }),
      all: (x) => x,
    };
    const counts = {};
    for (const [key, apply] of Object.entries(views)) {
      if (key !== "all") counts[key] = Number((await apply(q.clone()).count({ n: "*" }).first())?.n || 0);
    }
    const listed = views[filters.view](q.clone());
    const total = Number((await listed.clone().count({ n: "*" }).first())?.n || 0);
    const rows = await QaModel.findVisits(listed.clone()
      .orderBy("scheduledDate", filters.view === "upcoming" ? "asc" : "desc")
      .limit(filters.limit).offset((filters.page - 1) * filters.limit));
    return { visits: await decorateVisits(rows, today, ctx), total, page: filters.page, limit: filters.limit, counts, today };
  },

  // ---- The to-do page (1 Dec 2026) ----

  // What needs the reviewer's attention, most pressing first:
  //   reviews    open visits whose day has come — `mine` (I'm the reviewer) and `others` (someone
  //              else is: remind them, or hand it over); overdue first
  //   needVisit  educators with no visit planned and no report in NEEDS_VISIT_DAYS (or never)
  //   replies    educators' replies to reports in the last 14 days
  //   counts     the figures for the tiles
  async todo(req) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    await keepCurrent(ctx.ownerAdminId);
    const today = todayInKenya();
    const visible = await visibleFilter(ctx);
    const [dueRows, educators, replyRows, upcomingWeek, reportsThisMonth] = await Promise.all([
      QaModel.findVisits(visible(QaModel.visitsQuery()).where({ status: "open" }).where("scheduledDate", "<=", today).orderBy("scheduledDate", "asc").limit(200)),
      this.listEducators(req),
      QaModel.findVisits(visible(QaModel.visitsQuery()).where({ status: "submitted" }).whereNotNull("repliedAt")
        .where("repliedAt", ">=", new Date(Date.now() - 14 * 86400000)).orderBy("repliedAt", "desc").limit(20)),
      visible(QaModel.visitsQuery()).where({ status: "open" }).where("scheduledDate", ">", today).where("scheduledDate", "<=", addDays(today, 7)).count({ n: "*" }).first(),
      visible(QaModel.visitsQuery()).where({ status: "submitted" }).where("scheduledDate", ">=", `${today.slice(0, 7)}-01`).count({ n: "*" }).first(),
    ]);
    const due = await decorateVisits(dueRows, today, ctx);
    const replies = (await decorateVisits(replyRows, today, ctx)).map((v, i) => ({ ...v, repliedAt: replyRows[i].repliedAt }));
    const needVisit = educators.filter((e) => e.needsVisit && e.status !== "inactive")
      .sort((a, b) => (b.daysSinceReport ?? 1e6) - (a.daysSinceReport ?? 1e6) || a.name.localeCompare(b.name));
    const mine = due.filter((v) => v.reviewerId === ctx.userId);
    const others = due.filter((v) => v.reviewerId !== ctx.userId);
    return {
      today,
      needsVisitDays: NEEDS_VISIT_DAYS,
      reviews: { mine, others },
      needVisit,
      replies,
      counts: {
        due: due.length,
        overdue: due.filter((v) => v.daysLate > 0).length,
        upcomingWeek: Number(upcomingWeek?.n || 0),
        needVisit: needVisit.length,
        replies: replies.length,
        reportsThisMonth: Number(reportsThisMonth?.n || 0),
        educators: educators.length,
      },
    };
  },

  // Nudges the visit's reviewer about a review whose day has come (at most once a day — a second
  // press the same day sends nothing new). Not for your own review.
  async remindReviewer(req, id) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const today = todayInKenya();
    const { visit, teacher } = await loadVisit(ctx, id);
    if (!canWorkOnVisit(ctx, visit, teacher)) fail("Visit not found", 404);
    if (visit.status !== "open") fail(visit.status === "submitted" ? "This report has already been sent" : "This visit was cancelled", 409);
    if (visit.scheduledDate > today) fail("The visit hasn't happened yet — there's nothing to remind them about", 409);
    if (!visit.reviewerId) fail("Nobody is doing this visit — hand it to someone first", 409);
    if (visit.reviewerId === ctx.userId) fail("This review is yours to write", 409);
    const already = visit.reviewerRemindedAt && todayInKenyaOf(visit.reviewerRemindedAt) === today;
    if (!already) {
      await QaNotifications.reviewReminder(visit, teacherName(teacher), req.user.name || req.user.email, today);
      await QaModel.updateVisit(id, { reviewerRemindedAt: new Date() });
    }
    return { reminded: true, alreadyToday: Boolean(already), reviewerRemindedAt: already ? visit.reviewerRemindedAt : new Date() };
  },

  // Plans one visit for each chosen educator, on the same day with the same template (the
  // Educators table's "Plan visits"). Each educator succeeds or fails on its own: no reviewer
  // chosen means their own supervisor; their hub is their only one, else none.
  async bulkCreateVisits(req, data) {
    return bulkEach(req, data.teacherIds, async (teacherId) => {
      const hubs = await hubsOfTeacher(teacherId, contextOf(req).ownerAdminId);
      const visit = await this.createVisit(req, {
        teacherId, hubId: hubs.length === 1 ? hubs[0].id : null, templateId: data.templateId,
        reviewerId: data.reviewerId || null, visitType: data.visitType, scheduledDate: data.scheduledDate,
      });
      return { visitId: visit.id };
    });
  },

  // Regular visits for each chosen educator; one who already has regular visits is left as is.
  async bulkCreateSchedules(req, data) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const existing = new Set(await db("qa_schedules").whereIn("teacherId", data.teacherIds).where({ ownerAdminId: ctx.ownerAdminId, status: "active" }).pluck("teacherId"));
    return bulkEach(req, data.teacherIds, async (teacherId) => {
      if (existing.has(teacherId)) fail("Already has regular visits — change them in their row instead", 409);
      const hubs = await hubsOfTeacher(teacherId, ctx.ownerAdminId);
      const schedule = await this.createSchedule(req, {
        teacherId, hubId: hubs.length === 1 ? hubs[0].id : null, templateId: data.templateId,
        reviewerId: data.reviewerId || null, visitType: data.visitType, frequency: data.frequency, startDate: data.startDate,
      });
      return { scheduleId: schedule.id };
    });
  },

  // One visit, as this person may see it.
  //   reviewers   everything, the template to answer, and the educator's last few reports.
  //   educator    once the report is in: all of it, and their reply.
  //   hub         once the report is in: the score, per section, the strengths and areas to improve.
  async getVisit(req, id) {
    const ctx = contextOf(req);
    const today = todayInKenya();
    const { visit, teacher } = await loadVisit(ctx, id);
    const [view] = await decorateVisits([visit], today, ctx);
    const submitted = visit.status === "submitted";

    if (isReviewerKind(ctx)) {
      const writable = canWorkOnVisit(ctx, visit, teacher) && visit.status !== "cancelled";
      let template = visit.template;
      if (!template) {
        const current = await QaModel.findTemplate(visit.templateId);
        template = current ? templateBody(current) : null;
      }
      const earlierRows = await QaModel.findVisits(QaModel.visitsQuery()
        .where({ teacherId: visit.teacherId, ownerAdminId: visit.ownerAdminId, status: "submitted" }).whereNot({ id })
        .orderBy("scheduledDate", "desc").limit(4));
      return {
        ...view,
        template,
        answers: visit.answers || {},
        summary: visit.summary || {},
        score: visit.score,
        sectionScores: visit.sectionScores || [],
        startedAt: visit.startedAt,
        reply: visit.reply || null,
        repliedAt: visit.repliedAt,
        earlier: (await decorateVisits(earlierRows, today, ctx)).map((v) => ({ id: v.id, scheduledDate: v.scheduledDate, score: v.score, reviewerName: v.reviewerName, visitType: v.visitType })),
        // The side column (1 Dec 2026): the weakest area across earlier reports, their supervisor
        // and hubs.
        context: {
          weakest: weakestSection(earlierRows),
          supervisorName: teacher?.supervisorId ? (await namesFrom("users", [teacher.supervisorId])).get(teacher.supervisorId) || null : null,
          teacherEmail: teacher?.email || null,
          hubs: await hubsOfTeacher(visit.teacherId, visit.ownerAdminId),
        },
        reviewers: writable && visit.status === "open" ? await reviewerOptions(ctx) : [],
        hubs: writable && visit.status === "open" ? await hubsOfTeacher(visit.teacherId, visit.ownerAdminId) : [],
        permissions: {
          canReview: writable,
          canEdit: writable && visit.status === "open",
          canChangeTemplate: writable && visit.status === "open" && !visit.startedAt,
        },
      };
    }

    if (ctx.kind === "educator") {
      return {
        ...view,
        ...(submitted ? {
          template: visit.template,
          answers: visit.answers || {},
          summary: visit.summary || {},
          score: visit.score,
          sectionScores: visit.sectionScores || [],
          reply: visit.reply || null,
          repliedAt: visit.repliedAt,
        } : {}),
        permissions: { canReply: submitted },
      };
    }

    // The hub: a summary of the report.
    return {
      ...view,
      ...(submitted ? {
        score: visit.score,
        sectionScores: visit.sectionScores || [],
        summary: { strengths: visit.summary?.strengths || "", improvements: visit.summary?.improvements || "" },
      } : {}),
      permissions: {},
    };
  },

  // A visit planned on its own — ahead of time, or recorded on the day.
  async createVisit(req, data) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    await assertReviewable(ctx, data.teacherId);
    const teacher = await teacherOf(data.teacherId);
    const hubId = await checkHub(ctx, data.teacherId, data.hubId);
    await usableTemplate(ctx, data.templateId);
    const reviewerId = await resolveReviewer(ctx, data.reviewerId, teacher);
    const visit = await QaModel.createVisit({
      ownerAdminId: ctx.ownerAdminId, scheduleId: null, occurrenceDate: null, scheduledDate: data.scheduledDate,
      teacherId: data.teacherId, hubId, templateId: data.templateId, reviewerId, visitType: data.visitType, status: "open",
      createdBy: ctx.userId, updatedBy: ctx.userId,
    });
    await sendNotices(ctx.ownerAdminId);
    return this.getVisit(req, visit.id);
  },

  // Moving an open visit, or changing how it's done. A new date for an announced visit tells the
  // educator again (sendNotices — the notice is keyed by date).
  async updateVisit(req, id, data) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const { visit, teacher } = await loadVisit(ctx, id);
    if (!canWorkOnVisit(ctx, visit, teacher)) fail("Visit not found", 404);
    if (visit.status !== "open") fail(visit.status === "submitted" ? "This visit's report is in — it can't be moved" : "This visit was cancelled", 409);
    if (data.templateId !== visit.templateId) {
      if (visit.startedAt) fail("The review has been started on this template — it can't be changed now", 409);
      await usableTemplate(ctx, data.templateId);
    }
    const hubId = await checkHub(ctx, visit.teacherId, data.hubId);
    const reviewerId = await resolveReviewer(ctx, data.reviewerId, teacher);
    await QaModel.updateVisit(id, { scheduledDate: data.scheduledDate, visitType: data.visitType, templateId: data.templateId, hubId, reviewerId, updatedBy: ctx.userId });
    await sendNotices(ctx.ownerAdminId);
    return this.getVisit(req, id);
  },

  async cancelVisit(req, id) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const { visit, teacher } = await loadVisit(ctx, id);
    if (!canWorkOnVisit(ctx, visit, teacher)) fail("Visit not found", 404);
    if (visit.status !== "open") fail(visit.status === "submitted" ? "This visit's report is in — it can't be cancelled" : "This visit is already cancelled", 409);
    await QaModel.updateVisit(id, { status: "cancelled", updatedBy: ctx.userId });
    return this.getVisit(req, id);
  },

  // Saves the review — kept to finish later, or sent (`submit`). Sending needs every yes / no and
  // rubric item answered, and the strengths and areas to improve; it fixes the day of the visit,
  // works out the score and tells the educator (the first time). A sent report can be corrected.
  async saveReview(req, id, body) {
    const ctx = contextOf(req);
    requireReviewer(ctx);
    const today = todayInKenya();
    let firstSubmit = false;
    let recount = false;
    let teacherRow = null;
    await QaModel.transaction(async (trx) => {
      const { visit, teacher } = await loadVisit(ctx, id, { forUpdate: true, connection: trx });
      teacherRow = teacher;
      if (!canWorkOnVisit(ctx, visit, teacher)) fail("Visit not found", 404);
      if (visit.status === "cancelled") fail("This visit was cancelled", 409);
      let template = visit.template;
      if (!template) {
        const current = await QaModel.findTemplate(visit.templateId, trx);
        if (!current) fail("This visit's template no longer exists — choose another one for it", 409);
        template = templateBody(current);
      }
      const answers = cleanAnswers(template, body.answers);
      const summary = { strengths: body.summary?.strengths || "", improvements: body.summary?.improvements || "", remarks: body.summary?.remarks || "" };
      const { score, sectionScores } = scoreReview(template, answers);
      const sending = body.submit || visit.status === "submitted";
      const visitDate = body.visitDate || visit.scheduledDate;
      if (sending) {
        const problems = reviewProblems(template, answers, summary);
        if (visitDate > today) problems.push("The visit can't be in the future — choose the day you visited");
        if (problems.length) throw problemsError(problems);
      }
      firstSubmit = sending && visit.status !== "submitted";
      recount = sending;
      await QaModel.updateVisit(id, {
        template, answers, summary, score, sectionScores,
        startedAt: visit.startedAt || new Date(),
        updatedBy: ctx.userId,
        ...(sending ? { status: "submitted", scheduledDate: visitDate } : {}),
        ...(firstSubmit ? { submittedAt: new Date(), submittedBy: ctx.userId } : {}),
      }, trx);
    });
    // A sent (or corrected) report moves the educator's profile figures straight away — QA compounds.
    if (recount) {
      const visitTeacherId = (await QaModel.findVisit(id))?.teacherId;
      if (visitTeacherId) await require("../educator-profiles/educator-profile.stats").computeStats(visitTeacherId).catch((err) => console.error(`[qa] educator figures: ${err.message}`));
    }
    if (firstSubmit) {
      const visit = await QaModel.findVisit(id);
      const reviewerName = (await namesFrom("users", [visit.reviewerId])).get(visit.reviewerId) || "Your supervisor";
      await QaNotifications.submitted(visit, teacherRow, reviewerName);
    }
    return this.getVisit(req, id);
  },

  // The educator's reply to their report — changeable; the reviewer is told the first time.
  async saveReply(req, id, { reply }) {
    const ctx = contextOf(req);
    if (ctx.kind !== "educator") fail("Only the educator visited can reply", 403);
    const { visit, teacher } = await loadVisit(ctx, id);
    if (visit.status !== "submitted") fail("You can reply once the report is in", 409);
    if (!hasContent(reply)) fail("Write your reply");
    const first = !visit.repliedAt;
    await QaModel.updateVisit(id, { reply, repliedAt: new Date() });
    if (first) await QaNotifications.replied(visit, teacher);
    return this.getVisit(req, id);
  },
};

module.exports = QaService;
module.exports._internal = { visitRowsFor, generateAll, sendNotices };
