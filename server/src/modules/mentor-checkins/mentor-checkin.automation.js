const crypto = require("crypto");
const db = require("../../config/db");
const R = require("./mentor-checkin.rules");
const Notify = require("./mentor-checkin.notifications");
const { contextOf } = require("./mentor-checkin.access");
const { todayInKenya, addDays } = require("../checkins/checkin.dates");
const { generateId } = require("../../shared/utils/model.utils");
const { courseOrder, sessionNumbering } = require("../courses/session-numbering");

// Automatic parent–mentor check-ins (1 Dec 2026). The user's choices: both triggers, published
// automatically. A RULE says "after this session of this course, set up parent check-ins", with the
// settings a round has (days, hours, length, gap, how they're spread, online / in person, template).
//
//   trigger "class"    — when a class reaches the session ON ITS TIMETABLE. The calendar engine
//                        (TimetableService.resolveCalendar) gives the date the class teaches it
//                        (breaks, moved / merged sessions, a finished course), so the round is set
//                        up AUTO_LEAD_DAYS ahead and its check-ins land `offsetDays` after the
//                        session, over `windowDays`. One round per class: every family with a
//                        parent login, drawn at random onto free times exactly like a round set up
//                        by hand (the same draw, busy times, 3 days' notice, notices).
//   trigger "learner"  — when EACH learner reaches it: their session report for that session is
//                        published (from the day the rule was made — it never works through
//                        history). Their family gets one check-in at the first free time of their
//                        window, in a rolling round per class (siblings share one meeting).
//
// Never twice: every class (and learner) a rule acts on has one row in mentor_checkin_rule_targets
// (UNIQUE ruleId + targetKey), claimed before anything is made. Skipped, with the reason: a class
// that had check-ins set up by hand (or by another rule) within `skipRecentDays`; a family with a
// check-in in that time; a session reached too long ago. Problems (no educators, no parent can
// sign in, no free times…) are kept on the row, tried again on every run while the window lasts,
// and told to the admins once. A class can be paused on a rule; a rule can be paused.
//
// Runs from `npm run checkins:process` (hourly) for every workspace, and when the pages are opened
// (at most every 15 minutes per workspace).

const RULES = "mentor_checkin_rules";
const TARGETS = "mentor_checkin_rule_targets";
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const S = () => require("./mentor-checkin.service")._internal; // lazy: the service requires this file
const parseJson = (v, fallback) => { if (v == null) return fallback; if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return fallback; } };
const shapeRule = (row) => (row ? { ...row, days: parseJson(row.days, []), offsetDays: Number(row.offsetDays), windowDays: Number(row.windowDays), minutes: Number(row.minutes), gapMinutes: Number(row.gapMinutes), skipRecentDays: Number(row.skipRecentDays) } : row);
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const kenyaDate = (moment) => new Date(new Date(moment).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
const shortDay = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// ---- The course ----

// The course's sessions in course order, each labelled the way the course pages number them
// ("Module 2 · Session 3: Loops"). Numbers restart in each module, so a rule always names a session.
async function courseOutline(courseId) {
  const [sessions, modules, numbering] = await Promise.all([
    db("course_sessions").where({ courseId }).select("id", "title", "moduleId", "order"),
    db("course_modules").where({ courseId }).select("id", "name", "order"),
    sessionNumbering(courseId),
  ]);
  return courseOrder(sessions, modules).map((s, i) => {
    const n = numbering.get(s.id);
    const place = `${n?.moduleName ? `${n.moduleName} · ` : ""}Session ${n?.number ?? i + 1}`;
    return { id: s.id, position: i + 1, label: s.title ? `${place}: ${s.title}` : place, short: place };
  });
}

function triggerLabel(rule, trig, outline) {
  if (rule.point === "halfway") return trig ? `halfway (${trig.short})` : "halfway";
  if (rule.point === "last") return trig ? `the last session (${trig.short})` : "the last session";
  return trig ? trig.short : "a session no longer in the course";
}

// ---- Targets: what a rule did for each class / learner ----

async function targetRow(rule, targetKey, fields) {
  const existing = await db(TARGETS).where({ ruleId: rule.id, targetKey }).first();
  if (existing) return existing;
  const now = new Date();
  try {
    await db(TARGETS).insert({ id: generateId(), ruleId: rule.id, ownerAdminId: rule.ownerAdminId, targetKey, state: "waiting", paused: false, toldAdmins: false, createdAt: now, updatedAt: now, ...fields });
  } catch (err) {
    if (!S().isDuplicate(err)) throw err;
  }
  return db(TARGETS).where({ ruleId: rule.id, targetKey }).first();
}

// Takes a target for this run, so two runs at once (the hourly job and a page) never both act on
// it. A claim older than 10 minutes (a run that died) can be taken again.
async function claim(target) {
  const n = await db(TARGETS).where({ id: target.id }).where((w) => w.whereNot({ state: "working" }).orWhere("checkedAt", "<", new Date(Date.now() - 10 * 60 * 1000)))
    .update({ state: "working", checkedAt: new Date(), updatedAt: new Date() });
  return n === 1;
}

async function settle(target, patch, { rule, className, problemTitle } = {}) {
  const problem = patch.state === "problem" || patch.state === "moved";
  const tell = problem && !target.toldAdmins;
  await db(TARGETS).where({ id: target.id }).update({ note: null, ...patch, toldAdmins: problem ? true : false, checkedAt: new Date(), updatedAt: new Date() });
  if (tell && rule) {
    await Notify.autoProblem(rule.ownerAdminId, target.id, { title: problemTitle || `Automatic parent check-ins for ${className || "a class"} need you`, message: patch.note || "Open Parent–Mentor Check-ins → Automatic." });
  }
}

// The round settings a rule gives over a window. A template archived since is left off.
async function settingsOf(rule, win) {
  let templateId = rule.templateId || null;
  if (templateId) {
    const t = await db(S().TEMPLATES).where({ id: templateId }).first("status", "ownerAdminId");
    if (!t || t.status !== "active" || t.ownerAdminId !== rule.ownerAdminId) templateId = null;
  }
  return {
    templateId, format: rule.format, meetingLink: rule.meetingLink || null, location: rule.location || null,
    windowStart: win.windowStart, windowEnd: win.windowEnd, days: rule.days, dayStart: rule.dayStart, dayEnd: rule.dayEnd,
    minutes: rule.minutes, gapMinutes: rule.gapMinutes, spread: rule.spread,
  };
}

async function peopleOf(rule, classId) {
  try { return await S().classPeople(rule.ownerAdminId, classId); } catch { return null; }
}

// ---- Trigger "class": the class reaches the session on its timetable ----

async function sessionDateOnTimetable(classId, courseId, sessionId, today) {
  try {
    const TimetableService = require("../timetable/timetable.service");
    const { events } = await TimetableService.resolveCalendar({ classId, from: addDays(today, -240), to: addDays(today, 400) });
    return events.find((e) => e.courseId === courseId && e.sessionId === sessionId)?.date || null;
  } catch {
    return null;
  }
}

// A class's round, drawn and published like one set up by hand.
async function setUpClassRound(rule, people, win, today) {
  const { busyFor, publishRound } = S();
  if (!people.educators.length) return { problem: `${people.className} has no educators — give the course an educator on the class` };
  if (!people.families.length) {
    return { problem: people.withoutLogin.length ? `None of ${people.className}'s parents can sign in (${plural(people.withoutLogin.length, "learner")} without a parent login)` : `${people.className} has no learners` };
  }
  if (rule.format === "online" && !rule.meetingLink) return { problem: "The rule is online but has no link to join — add one to the rule" };
  const settings = await settingsOf(rule, win);
  const slots = R.buildSlots(settings, { earliest: R.firstAllowedDate(today) });
  if (!slots.length) return { problem: `The rule's days and hours give no times between ${shortDay(win.windowStart)} and ${shortDay(win.windowEnd)}` };
  const busy = await busyFor(people.educators.map((e) => e.id), slots[0].date, slots[slots.length - 1].date, { classId: people.cls.id });
  const draw = R.assignTimes(people.families.map((f) => ({ parentUserId: f.parentUserId })), slots, busy, { spread: settings.spread, randomInt: (n) => crypto.randomInt(n) });
  if (!draw.meetings.length) return { problem: `No free times between ${shortDay(win.windowStart)} and ${shortDay(win.windowEnd)} — the educators are busy then. Widen the rule's days or hours.` };
  const familyOf = new Map(people.families.map((f) => [f.parentUserId, f]));
  const rows = draw.meetings.map((m) => ({ family: familyOf.get(m.parentUserId), slot: { date: m.date, startTime: m.startTime, endTime: m.endTime }, key: R.slotKey(m.date, m.startTime) }));
  const { roundId, round } = await publishRound({ ownerAdminId: rule.ownerAdminId, people, settings, rows, ruleId: rule.id });
  const notes = [];
  if (draw.short) notes.push(`${plural(draw.short, "family", "families")} got no time — not enough free times`);
  if (people.withoutLogin.length) notes.push(`${plural(people.withoutLogin.length, "learner")} left out (no parent login)`);
  return { roundId, round, count: rows.length, note: notes.join(" · ") || null };
}

async function runClassRule(rule, trig, outline, today, stats) {
  const { ROUNDS, MEETINGS } = S();
  const scheduled = await db("timetable_course_schedules").where({ courseId: rule.courseId }).distinct("classId").pluck("classId");
  if (!scheduled.length) return;
  const hubs = await db("learning_hubs").where({ ownerAdminId: rule.ownerAdminId }).where((w) => w.whereNull("status").orWhere({ status: "active" })).pluck("id");
  const classes = await db("classes").whereIn("id", scheduled).where({ status: "active" }).whereIn("schoolId", hubs.length ? hubs : ["__none__"]).select("id");
  const label = triggerLabel(rule, trig, outline);
  const course = await db("courses").where({ id: rule.courseId }).first("name");
  for (const { id: classId } of classes) {
    const target = await targetRow(rule, `class:${classId}`, { kind: "class", classId });
    if (target.paused) continue;

    // Already set up: keep an eye on it.
    if (target.roundId) {
      const round = await db(ROUNDS).where({ id: target.roundId }).first("id", "status");
      if (!round || round.status === "cancelled") {
        if (target.state !== "skipped") await settle(target, { state: "skipped", note: "Its check-ins were cancelled by hand", roundId: target.roundId });
        continue;
      }
      // The session moved later than check-ins not yet held: say so (never moved silently).
      const date = await sessionDateOnTimetable(classId, rule.courseId, trig.id, today);
      if (date && date !== target.triggerDate) {
        const first = await db(MEETINGS).where({ roundId: round.id }).whereNot({ status: "cancelled" }).orderBy("date", "asc").first("date");
        const written = await db(MEETINGS).where({ roundId: round.id }).whereNotNull("reportSubmittedAt").first("id");
        if (first && first.date < date && !written) {
          const people = await peopleOf(rule, classId);
          await settle(target, { state: "moved", roundId: round.id, triggerDate: target.triggerDate, note: `The class now reaches ${label} on ${shortDay(date)}, after these check-ins start (${shortDay(first.date)}). Move or cancel them.` }, { rule, className: people?.className, problemTitle: `${people?.className || "A class"}: the session moved after its check-ins` });
        } else if (target.state === "moved") {
          await settle(target, { state: "set_up", roundId: round.id, triggerDate: target.triggerDate });
        }
      }
      continue;
    }
    if (["set_up", "skipped"].includes(target.state)) continue;
    if (!(await claim(target))) continue;

    const triggerDate = await sessionDateOnTimetable(classId, rule.courseId, trig.id, today);
    if (!triggerDate) { await settle(target, { state: "waiting", triggerDate: null, note: `${label} isn't on this class's timetable yet` }); continue; }
    if (!R.classRoundDue(triggerDate, today)) {
      await settle(target, { state: "waiting", triggerDate, note: `Sets up around ${shortDay(addDays(triggerDate, -R.AUTO_LEAD_DAYS))}, ${R.AUTO_LEAD_DAYS} days before the class reaches it` });
      continue;
    }
    const win = R.autoWindow(triggerDate, rule, today);
    if (win.skip) { await settle(target, { state: "skipped", triggerDate, note: `The class reached it on ${shortDay(triggerDate)} — too long ago to set check-ins up` }); continue; }
    // Check-ins set up for the class recently — by hand or another rule — cover it.
    const recent = await db(ROUNDS).where({ classId, status: "published" })
      .where((w) => w.whereNull("ruleId").orWhereNot({ ruleId: rule.id }))
      .where("windowEnd", ">=", addDays(triggerDate, -rule.skipRecentDays)).orderBy("windowStart", "desc").first("windowStart", "windowEnd", "ruleId");
    if (recent) {
      await settle(target, { state: "skipped", triggerDate, note: `Covered by check-ins ${recent.ruleId ? "set up by another rule" : "set up by hand"} for ${shortDay(recent.windowStart)} – ${shortDay(recent.windowEnd)}` });
      continue;
    }
    const people = await peopleOf(rule, classId);
    if (!people) { await settle(target, { state: "skipped", triggerDate, note: "The class can't be found in this workspace any more" }); continue; }
    try {
      const result = await setUpClassRound(rule, people, win, today);
      if (result.problem) {
        await settle(target, { state: "problem", triggerDate, note: result.problem }, { rule, className: people.className, problemTitle: `Automatic parent check-ins for ${people.className} couldn't be set up` });
        stats.problems += 1;
      } else {
        await settle(target, { state: "set_up", triggerDate, roundId: result.roundId, note: result.note });
        await Notify.autoRoundSetUp(result.round, { className: people.className, courseName: course?.name || "the course", sessionLabel: label, count: result.count });
        stats.rounds += 1;
      }
    } catch (err) {
      console.error(`[mentor-checkins] automatic round for ${classId}:`, err.message);
      await settle(target, { state: "problem", triggerDate, note: err.statusCode && err.statusCode < 500 ? err.message : "Something went wrong setting them up — it will be tried again" }, { rule, className: people.className });
      stats.problems += 1;
    }
  }
}

// ---- Trigger "learner": each learner reaches the session ----

// The class's rolling round for this rule: one round its families' check-ins are added to as each
// learner gets there. Made the first time it's needed, its window stretched to fit each check-in.
async function rollingRound(rule, people, win, classTarget) {
  const { ROUNDS, publishRound, shapeRound } = S();
  if (classTarget.roundId) {
    const round = await db(ROUNDS).where({ id: classTarget.roundId }).first();
    if (round && round.status === "published") {
      const patch = {};
      if (win.windowStart < round.windowStart) patch.windowStart = win.windowStart;
      if (win.windowEnd > round.windowEnd) patch.windowEnd = win.windowEnd;
      if (Object.keys(patch).length) await db(ROUNDS).where({ id: round.id }).update({ ...patch, updatedAt: new Date() });
      return shapeRound({ ...round, ...patch });
    }
  }
  const settings = await settingsOf(rule, win);
  const { round } = await publishRound({ ownerAdminId: rule.ownerAdminId, people, settings, rows: [], ruleId: rule.id });
  await db(TARGETS).where({ id: classTarget.id }).update({ roundId: round.id, state: "set_up", note: "Families are added as each learner reaches the session", checkedAt: new Date(), updatedAt: new Date() });
  return round;
}

async function addFamilyCheckin(rule, people, family, learnerId, reachedOn, today, classTarget) {
  const { MEETINGS, busyFor, learnerNames, userNames, educatorUserIds, shapeMeeting, isDuplicate } = S();
  if (!people.educators.length) return { problem: `${people.className} has no educators — give the course an educator on the class` };
  if (rule.format === "online" && !rule.meetingLink) return { problem: "The rule is online but has no link to join — add one to the rule" };
  const win = R.autoWindow(reachedOn, rule, today);
  if (win.skip) return { skipped: `Reached it on ${shortDay(reachedOn)} — too long ago to set a check-in up` };
  const round = await rollingRound(rule, people, win, classTarget);

  // A brother or sister already has a check-in coming in this round: they share it.
  const sibling = (await db(MEETINGS).where({ roundId: round.id, parentUserId: family.parentUserId, status: "scheduled" }).whereNull("reportSubmittedAt").where("date", ">=", today).first());
  if (sibling) {
    const m = shapeMeeting(sibling);
    if (!m.learnerIds.includes(learnerId)) await db(MEETINGS).where({ id: m.id }).update({ learnerIds: JSON.stringify([...m.learnerIds, learnerId]), updatedAt: new Date() });
    return { roundId: round.id, meetingId: m.id, note: "Shares the check-in already booked for a brother or sister" };
  }

  const settings = await settingsOf(rule, win);
  const slots = R.buildSlots(settings, { earliest: R.firstAllowedDate(today) });
  if (!slots.length) return { problem: `The rule's days and hours give no times between ${shortDay(win.windowStart)} and ${shortDay(win.windowEnd)}` };
  const busy = await busyFor(people.educators.map((e) => e.id), slots[0].date, slots[slots.length - 1].date, { classId: people.cls.id });
  const free = slots.filter((s) => !R.isBusy(s, busy));
  for (const slot of free.slice(0, 5)) {
    const now = new Date();
    const meeting = {
      id: generateId(), ownerAdminId: rule.ownerAdminId, roundId: round.id, hubId: people.hub.id, classId: people.cls.id,
      parentUserId: family.parentUserId, learnerIds: JSON.stringify(family.learners.filter((l) => l.id === learnerId).map((l) => l.id)),
      date: slot.date, startTime: slot.startTime, endTime: slot.endTime, slotKey: slot.key, status: "scheduled", createdAt: now, updatedAt: now,
    };
    try {
      await db(MEETINGS).insert(meeting);
    } catch (err) {
      if (isDuplicate(err)) continue; // someone just took that time — try the next
      throw err;
    }
    const [learners, parents] = await Promise.all([learnerNames([learnerId]), userNames([family.parentUserId])]);
    const childNames = [learners.get(learnerId)?.first].filter(Boolean);
    await Notify.scheduled(round, meeting, { childNames, educatorNames: people.educators.map((e) => e.name) });
    await Notify.autoMeeting(round, meeting, await educatorUserIds(people.educators.map((e) => e.id)), { parentName: parents.get(family.parentUserId), childNames, className: people.className });
    return { roundId: round.id, meetingId: meeting.id };
  }
  return { problem: `No free time between ${shortDay(win.windowStart)} and ${shortDay(win.windowEnd)} — the educators are busy then. Widen the rule's days or hours.` };
}

async function runLearnerRule(rule, trig, outline, today, stats) {
  const { MEETINGS } = S();
  const reports = await db("reports").where({ courseId: rule.courseId, sessionId: trig.id, status: "published" })
    .whereNotNull("classId").whereNotNull("publishedAt")
    .where("publishedAt", ">=", new Date(`${rule.activeFrom}T00:00:00+03:00`))
    .select("learnerId", "classId", "publishedAt");
  if (!reports.length) return;
  const handled = new Set(await db(TARGETS).where({ ruleId: rule.id, kind: "learner" }).whereIn("state", ["set_up", "skipped"]).pluck("targetKey"));
  const byClass = new Map();
  for (const r of reports) {
    if (handled.has(`learner:${r.classId}:${r.learnerId}`)) continue;
    (byClass.get(r.classId) || byClass.set(r.classId, []).get(r.classId)).push(r);
  }
  for (const [classId, list] of byClass) {
    const people = await peopleOf(rule, classId);
    if (!people) continue; // not a class of this workspace
    const classTarget = await targetRow(rule, `class:${classId}`, { kind: "class", classId });
    if (classTarget.paused) continue;
    for (const r of list) {
      const target = await targetRow(rule, `learner:${classId}:${r.learnerId}`, { kind: "learner", classId, learnerId: r.learnerId, triggerDate: kenyaDate(r.publishedAt) });
      if (["set_up", "skipped"].includes(target.state)) continue;
      if (!(await claim(target))) continue;
      const reachedOn = kenyaDate(r.publishedAt);
      const family = people.families.find((f) => f.learners.some((l) => l.id === r.learnerId));
      if (!family) {
        const left = people.withoutLogin.find((l) => l.id === r.learnerId);
        await settle(target, left
          ? { state: "problem", triggerDate: reachedOn, note: `${left.name}: ${left.reason.toLowerCase()} — no check-in can be booked` }
          : { state: "skipped", triggerDate: reachedOn, note: "No longer in the class" }, { rule, className: people.className, problemTitle: `A parent check-in in ${people.className} couldn't be booked` });
        if (left) stats.problems += 1;
        continue;
      }
      // A check-in for the family in this class recently (or still to come): they've been met.
      // (One still to come in this rule's own round is shared instead — a brother or sister.)
      const recent = await db(MEETINGS).where({ classId, parentUserId: family.parentUserId }).whereNot({ status: "cancelled" })
        .where("date", ">=", addDays(today, -rule.skipRecentDays)).orderBy("date", "desc").first("date", "roundId", "status", "reportSubmittedAt");
      const sharable = recent && recent.roundId === classTarget.roundId && recent.date >= today && recent.status === "scheduled" && !recent.reportSubmittedAt;
      if (recent && !sharable) {
        await settle(target, { state: "skipped", triggerDate: reachedOn, note: `The family has a check-in on ${shortDay(recent.date)} already` });
        continue;
      }
      try {
        const result = await addFamilyCheckin(rule, people, family, r.learnerId, reachedOn, today, await db(TARGETS).where({ id: classTarget.id }).first());
        if (result.problem) {
          await settle(target, { state: "problem", triggerDate: reachedOn, note: result.problem }, { rule, className: people.className, problemTitle: `A parent check-in in ${people.className} couldn't be booked` });
          stats.problems += 1;
        } else if (result.skipped) {
          await settle(target, { state: "skipped", triggerDate: reachedOn, note: result.skipped });
        } else {
          await settle(target, { state: "set_up", triggerDate: reachedOn, roundId: result.roundId, meetingId: result.meetingId, note: result.note || null });
          stats.meetings += 1;
        }
      } catch (err) {
        console.error(`[mentor-checkins] automatic check-in for ${r.learnerId}:`, err.message);
        await settle(target, { state: "problem", triggerDate: reachedOn, note: "Something went wrong booking it — it will be tried again" }, { rule, className: people.className });
        stats.problems += 1;
      }
    }
  }
}

// ---- Running ----

async function runRule(rule, today, stats) {
  const outline = await courseOutline(rule.courseId);
  const trig = R.triggerSession(outline, rule.point, rule.sessionId);
  if (!trig) return; // shown on the rule as a problem (summary)
  if (rule.trigger === "learner") await runLearnerRule(rule, trig, outline, today, stats);
  else await runClassRule(rule, trig, outline, today, stats);
}

async function runWorkspace(ownerAdminId, today = todayInKenya()) {
  const stats = { rules: 0, rounds: 0, meetings: 0, problems: 0 };
  const rules = (await db(RULES).where({ ownerAdminId, status: "active" })).map(shapeRule);
  for (const rule of rules) {
    stats.rules += 1;
    try { await runRule(rule, today, stats); } catch (err) { console.error(`[mentor-checkins] rule ${rule.id}:`, err.message); }
  }
  return stats;
}

// The hourly job: every workspace with an active rule.
async function runAll() {
  const owners = await db(RULES).where({ status: "active" }).distinct("ownerAdminId").pluck("ownerAdminId");
  const total = { workspaces: owners.length, rules: 0, rounds: 0, meetings: 0, problems: 0 };
  for (const owner of owners) {
    const s = await runWorkspace(owner);
    for (const k of ["rules", "rounds", "meetings", "problems"]) total[k] += s[k];
  }
  return total;
}

// When a page is opened: at most every 15 minutes per workspace.
const lastRun = new Map();
async function keepCurrent(ownerAdminId, { force = false } = {}) {
  if (!ownerAdminId) return null;
  if (!force && Date.now() - (lastRun.get(ownerAdminId) || 0) < 15 * 60 * 1000) return null;
  lastRun.set(ownerAdminId, Date.now());
  try { return await runWorkspace(ownerAdminId); } catch (err) { lastRun.delete(ownerAdminId); console.error("[mentor-checkins] automatic check-ins:", err.message); return null; }
}

// ---- The rules, for managers ----

async function managerCtx(req, { manage = false } = {}) {
  const ctx = await contextOf(req);
  if (!ctx || ctx.kind !== "manager") fail("Only an admin can do that", 403);
  if (manage && !ctx.canManage) fail("Your role can see parent check-ins but not set them up", 403);
  return ctx;
}

async function loadRule(ctx, id) {
  const rule = shapeRule(await db(RULES).where({ id }).first());
  if (!rule || rule.ownerAdminId !== ctx.ownerAdminId) fail("Rule not found", 404);
  return rule;
}

async function checkRule(ctx, body, before = null) {
  const course = await db("courses").where({ id: body.courseId }).first("id", "name");
  if (!course) fail("Choose a course");
  if (before && before.courseId !== body.courseId) fail("A rule stays with its course — make a new rule for another course", 409);
  if (before && before.trigger !== body.trigger) fail("A rule keeps its trigger — make a new rule to trigger it the other way", 409);
  const outline = await courseOutline(body.courseId);
  if (!outline.length) fail(`${course.name} has no sessions yet`);
  if (body.point === "session" && !outline.some((s) => s.id === body.sessionId)) fail("Choose one of the course's sessions");
  if (body.format === "online" && !body.meetingLink) fail("Add the link to join — the families and educators get it with their reminders");
  if (R.toMinutes(body.dayEnd) - R.toMinutes(body.dayStart) < body.minutes) fail("The hours are shorter than one check-in");
  if (body.templateId) {
    const t = await db(S().TEMPLATES).where({ id: body.templateId }).first("ownerAdminId", "status", "name");
    if (!t || t.ownerAdminId !== ctx.ownerAdminId) fail("Template not found", 404);
    if (t.status !== "active" && body.templateId !== before?.templateId) fail(`"${t.name}" is archived — choose another template`, 409);
  }
}

const ruleFields = (body) => ({
  courseId: body.courseId, trigger: body.trigger, point: body.point, sessionId: body.point === "session" ? body.sessionId : null,
  offsetDays: body.offsetDays, windowDays: body.windowDays, days: JSON.stringify(body.days), dayStart: body.dayStart, dayEnd: body.dayEnd,
  minutes: body.minutes, gapMinutes: body.gapMinutes, spread: body.spread, format: body.format,
  meetingLink: body.format === "online" ? body.meetingLink : null, location: body.format === "in_person" ? body.location || null : null,
  templateId: body.templateId || null, skipRecentDays: body.skipRecentDays,
});

// Every rule with what it has done: per class (and per learner for "learner" rules) its state.
async function listRules(req) {
  const ctx = await managerCtx(req);
  await keepCurrent(ctx.ownerAdminId);
  const rules = (await db(RULES).where({ ownerAdminId: ctx.ownerAdminId }).orderBy("createdAt", "desc")).map(shapeRule);
  if (!rules.length) return [];
  const ruleIds = rules.map((r) => r.id);
  const targets = await db(TARGETS).whereIn("ruleId", ruleIds).orderBy("updatedAt", "desc");
  const [courses, classes, learners, templates] = await Promise.all([
    db("courses").whereIn("id", [...new Set(rules.map((r) => r.courseId))]).select("id", "name"),
    targets.length ? db("classes").whereIn("id", [...new Set(targets.map((t) => t.classId))]).select("id", "gradeName", "streamName", "schoolId") : [],
    S().learnerNames(targets.map((t) => t.learnerId)),
    db(S().TEMPLATES).whereIn("id", rules.map((r) => r.templateId).filter(Boolean).concat(["__none__"])).select("id", "name"),
  ]);
  const hubNames = new Map(classes.length ? (await db("learning_hubs").whereIn("id", [...new Set(classes.map((c) => c.schoolId))]).select("id", "name")).map((h) => [h.id, h.name]) : []);
  const classOf = new Map(classes.map((c) => [c.id, { name: S().classLabel(c), hubName: hubNames.get(c.schoolId) || null }]));
  const courseName = new Map(courses.map((c) => [c.id, c.name]));
  const templateName = new Map(templates.map((t) => [t.id, t.name]));
  const out = [];
  for (const rule of rules) {
    const outline = await courseOutline(rule.courseId);
    const trig = R.triggerSession(outline, rule.point, rule.sessionId);
    const mine = targets.filter((t) => t.ruleId === rule.id);
    const view = (t) => ({
      id: t.id, kind: t.kind, classId: t.classId, className: classOf.get(t.classId)?.name || "Class", hubName: classOf.get(t.classId)?.hubName || null,
      learnerId: t.learnerId || null, learnerName: t.learnerId ? learners.get(t.learnerId)?.full || "Learner" : null,
      state: t.state === "working" ? "waiting" : t.state, note: t.note || null, triggerDate: t.triggerDate || null, roundId: t.roundId || null, meetingId: t.meetingId || null, paused: Boolean(t.paused), checkedAt: t.checkedAt,
    });
    const counts = { set_up: 0, waiting: 0, skipped: 0, problem: 0 };
    for (const t of mine.filter((x) => x.kind === (rule.trigger === "learner" ? "learner" : "class"))) {
      const s = t.state === "moved" ? "problem" : t.state === "working" ? "waiting" : t.state;
      counts[s] = (counts[s] || 0) + 1;
    }
    out.push({
      id: rule.id, courseId: rule.courseId, courseName: courseName.get(rule.courseId) || "Course", trigger: rule.trigger, point: rule.point, sessionId: rule.sessionId,
      triggerLabel: triggerLabel(rule, trig, outline), problem: trig ? null : "The chosen session is no longer in the course — choose another",
      offsetDays: rule.offsetDays, windowDays: rule.windowDays, days: rule.days, dayStart: rule.dayStart, dayEnd: rule.dayEnd, minutes: rule.minutes, gapMinutes: rule.gapMinutes,
      spread: rule.spread, format: rule.format, meetingLink: rule.meetingLink, location: rule.location, templateId: rule.templateId, templateName: templateName.get(rule.templateId) || null,
      skipRecentDays: rule.skipRecentDays, status: rule.status, activeFrom: rule.activeFrom, createdAt: rule.createdAt,
      counts, classes: mine.filter((t) => t.kind === "class").map(view), learners: mine.filter((t) => t.kind === "learner").map(view),
    });
  }
  return out;
}

// The courses a rule can be for — those the workspace's classes run — each with its outline.
async function options(req) {
  const ctx = await managerCtx(req);
  const hubs = await db("learning_hubs").where({ ownerAdminId: ctx.ownerAdminId }).pluck("id");
  const classes = hubs.length ? await db("classes").whereIn("schoolId", hubs).where({ status: "active" }).whereNotNull("curriculumId").select("curriculumId", "gradeId") : [];
  const CurriculumVersionService = require("../curriculum/versions/curriculum-versions.service");
  const pairs = [...new Map(classes.map((c) => [`${c.curriculumId}:${c.gradeId}`, c])).values()];
  const courseIds = new Set();
  for (const p of pairs) {
    for (const c of await CurriculumVersionService.getCurrentCourses(p.curriculumId, p.gradeId).catch(() => [])) courseIds.add(c.id);
  }
  const courses = courseIds.size ? await db("courses").whereIn("id", [...courseIds]).select("id", "name").orderBy("name", "asc") : [];
  const timetabled = new Set(courseIds.size ? await db("timetable_course_schedules").whereIn("courseId", [...courseIds]).distinct("courseId").pluck("courseId") : []);
  const out = [];
  for (const c of courses) out.push({ id: c.id, name: c.name, onTimetable: timetabled.has(c.id), sessions: await courseOutline(c.id) });
  return { courses: out, leadDays: R.AUTO_LEAD_DAYS };
}

async function createRule(req, body) {
  const ctx = await managerCtx(req, { manage: true });
  await checkRule(ctx, body);
  const id = generateId();
  const now = new Date();
  await db(RULES).insert({ id, ownerAdminId: ctx.ownerAdminId, ...ruleFields(body), status: "active", activeFrom: todayInKenya(), createdBy: ctx.userId, updatedBy: ctx.userId, createdAt: now, updatedAt: now });
  await keepCurrent(ctx.ownerAdminId, { force: true });
  return (await listRules(req)).find((r) => r.id === id);
}

// Changes apply to check-ins set up from now on; ones already set up keep their times.
async function updateRule(req, id, body) {
  const ctx = await managerCtx(req, { manage: true });
  const before = await loadRule(ctx, id);
  await checkRule(ctx, body, before);
  await db(RULES).where({ id }).update({ ...ruleFields(body), updatedBy: ctx.userId, updatedAt: new Date() });
  // Waiting and problem rows are worked out again with the new settings.
  await db(TARGETS).where({ ruleId: id }).whereIn("state", ["waiting", "problem"]).update({ state: "waiting", toldAdmins: false, updatedAt: new Date() });
  await keepCurrent(ctx.ownerAdminId, { force: true });
  return (await listRules(req)).find((r) => r.id === id);
}

async function setRuleStatus(req, id, status) {
  const ctx = await managerCtx(req, { manage: true });
  await loadRule(ctx, id);
  await db(RULES).where({ id }).update({ status, updatedBy: ctx.userId, updatedAt: new Date() });
  if (status === "active") await keepCurrent(ctx.ownerAdminId, { force: true });
  return (await listRules(req)).find((r) => r.id === id);
}

// Deleting a rule never touches check-ins it already set up.
async function deleteRule(req, id) {
  const ctx = await managerCtx(req, { manage: true });
  await loadRule(ctx, id);
  await db(TARGETS).where({ ruleId: id }).del();
  await db(RULES).where({ id }).del();
  return { deleted: true };
}

async function pauseClass(req, id, classId, paused) {
  const ctx = await managerCtx(req, { manage: true });
  const rule = await loadRule(ctx, id);
  const cls = await db("classes").where({ id: classId }).first("id", "schoolId");
  const hub = cls && await db("learning_hubs").where({ id: cls.schoolId, ownerAdminId: ctx.ownerAdminId }).first("id");
  if (!hub) fail("Class not found", 404);
  const target = await targetRow(rule, `class:${classId}`, { kind: "class", classId });
  await db(TARGETS).where({ id: target.id }).update({ paused: Boolean(paused), updatedAt: new Date() });
  if (!paused) await keepCurrent(ctx.ownerAdminId, { force: true });
  return (await listRules(req)).find((r) => r.id === id);
}

async function runNow(req) {
  const ctx = await managerCtx(req, { manage: true });
  return (await keepCurrent(ctx.ownerAdminId, { force: true })) || { rules: 0, rounds: 0, meetings: 0, problems: 0 };
}

// For the managers' to-do page: what the rules need from someone, and what they set up lately.
async function todoSummary(ownerAdminId) {
  await keepCurrent(ownerAdminId);
  const { ROUNDS } = S();
  const problems = await db(`${TARGETS} as t`).join(`${RULES} as r`, "r.id", "t.ruleId")
    .where("t.ownerAdminId", ownerAdminId).where("r.status", "active").where("t.paused", false).whereIn("t.state", ["problem", "moved"])
    .select("t.id", "t.ruleId", "t.kind", "t.classId", "t.learnerId", "t.state", "t.note", "t.roundId", "t.triggerDate", "r.courseId").limit(100);
  const since = new Date(Date.now() - 7 * 86400000);
  const recentRounds = await db(ROUNDS).where({ ownerAdminId, status: "published" }).whereNotNull("ruleId").where("createdAt", ">=", since).orderBy("createdAt", "desc").limit(20);
  const recentMeetings = Number((await db(`${TARGETS}`).where({ ownerAdminId, kind: "learner", state: "set_up" }).where("updatedAt", ">=", since).count({ n: "*" }).first())?.n || 0);
  const classIds = [...new Set([...problems.map((p) => p.classId), ...recentRounds.map((r) => r.classId)])];
  const classes = classIds.length ? await db("classes").whereIn("id", classIds).select("id", "gradeName", "streamName", "schoolId") : [];
  const hubNames = new Map(classes.length ? (await db("learning_hubs").whereIn("id", [...new Set(classes.map((c) => c.schoolId))]).select("id", "name")).map((h) => [h.id, h.name]) : []);
  const classOf = new Map(classes.map((c) => [c.id, { name: S().classLabel(c), hubName: hubNames.get(c.schoolId) || null }]));
  const courseNames = new Map((await db("courses").whereIn("id", [...new Set(problems.map((p) => p.courseId))].concat(["__none__"])).select("id", "name")).map((c) => [c.id, c.name]));
  const learners = await S().learnerNames(problems.map((p) => p.learnerId));
  const counts = recentRounds.length ? await db("mentor_checkin_meetings").whereIn("roundId", recentRounds.map((r) => r.id)).select("roundId").count({ n: "*" }).groupBy("roundId") : [];
  const countOf = new Map(counts.map((c) => [c.roundId, Number(c.n)]));
  return {
    problems: problems.map((p) => ({
      id: p.id, ruleId: p.ruleId, state: p.state, note: p.note, roundId: p.roundId, classId: p.classId,
      className: classOf.get(p.classId)?.name || "Class", hubName: classOf.get(p.classId)?.hubName || null,
      learnerName: p.learnerId ? learners.get(p.learnerId)?.full || "Learner" : null, courseName: courseNames.get(p.courseId) || "Course",
    })),
    recent: recentRounds.map((r) => ({ roundId: r.id, classId: r.classId, className: classOf.get(r.classId)?.name || "Class", hubName: classOf.get(r.classId)?.hubName || null, windowStart: r.windowStart, windowEnd: r.windowEnd, families: countOf.get(r.id) || 0, createdAt: r.createdAt })),
    recentMeetings,
  };
}

module.exports = {
  runAll, runWorkspace, keepCurrent, listRules, options, createRule, updateRule, setRuleStatus, deleteRule, pauseClass, runNow, todoSummary,
  _internal: { courseOutline, triggerLabel, setUpClassRound, sessionDateOnTimetable },
};
