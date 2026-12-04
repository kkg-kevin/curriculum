// Educator claims by module (4 Dec 2026, the user's decision) — the pure rules, tested in
// test/claim-modules.test.js. claim.service.js loads the records and calls these.
//
// WHAT IS CLAIMED. A course with two or more modules is claimed one MODULE at a time; a course with
// one module (or none) is claimed as a whole, as before. Sessions of a multi-module course that sit
// in no module (or a deleted one) are claimed together as "Other sessions". Each of these is a
// claim UNIT, stored on a claim as `moduleId`: the module's id, "other", or null for the whole
// course.
//
// EACH UNIT, on the way of paying the course is claimed on:
//   advance  `advancePercent` of the unit's value, once, while the unit still has sessions to
//            deliver, and once the workspace's minimum coverage is reached (counted within the unit).
//   full     every delivered session of the unit not yet paid for, once the whole unit is
//            delivered, less what is left of the unit's advance. Modules are claimed in any order.
// A claim records the sessions it paid for (`sessionIds`), so no session is ever paid twice: a
// session added to a module after it was claimed (or moved into it) can be claimed on its own
// later, as a top-up.
//
// ADVANCES ARE USED UP, NEVER PAID TWICE. A full claim takes off the advances it uses
// (`deductions`: [{ claimId, amount }]); an advance's remainder is its amount less every live full
// claim's deductions from it. A course-wide advance from before modules were claimed (moduleId
// null on a multi-module course) is taken off the module payments in the order they're claimed
// until it's used up; while some of it is left, no module advance can be asked for.
//
// The way of paying stays the course's: once any claim on the course is live, every unit is
// claimed the same way (claim.service.js's buildOptions).

const { validOn } = require("../timetable/timetable.rules");

const PENDING = ["pending_supervisor", "pending_admin"];
const COURSE_KEY = "course";
const OTHER_KEY = "other";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const wholeShillings = (value) => Math.round(Number(value) || 0);
const roundUnits = (value) => Math.round(value * 100) / 100;
const isPending = (claim) => PENDING.includes(claim.status);
const isLive = (claim) => claim.status !== "rejected";
const byCreated = (a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")) || String(a.id).localeCompare(String(b.id));

// The unit a stored claim belongs to.
const unitKeyOf = (claim) => claim?.moduleId || COURSE_KEY;

// "Module 2 · Game Creators" — or just the name when it already says "Module 2". Null for a
// course claimed whole. (Client copy: claims/shared.jsx's moduleLabel.)
function moduleLabel(x) {
  const name = x?.moduleName;
  if (!name) return null;
  if (!x.moduleNumber || /^module\s*\d+/i.test(String(name).trim())) return name;
  return `Module ${x.moduleNumber} · ${name}`;
}

// Held by a claim while it waits for review (teacher_claims.liveKey, UNIQUE): two requests of
// the same kind for the same unit sent at once can't both be saved.
const liveKeyOf = ({ teacherId, classId, courseId, unitKey, type }) => [teacherId, classId, courseId, unitKey || COURSE_KEY, type].join("|");

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function weekdayOf(dateStr) {
  const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function hoursBetween(startTime, endTime) {
  if (!startTime || !endTime) return 0;
  const [sh, sm] = String(startTime).split(":").map(Number);
  const [eh, em] = String(endTime).split(":").map(Number);
  const minutes = eh * 60 + em - (sh * 60 + sm);
  return minutes > 0 ? minutes / 60 : 0;
}

// How many delivered sessions an advance needs on a unit of `sessionsTotal` sessions: the
// percentage (rounded up — 25% of 10 sessions = 3) OR the number of sessions, whichever is
// reached first, so the smaller of the two that are set. Neither set means no minimum.
function requiredCoverage(settings, sessionsTotal) {
  const percent = Number(settings.advanceCoveragePercent) || 0;
  const sessions = Number(settings.advanceCoverageSessions) || 0;
  const options = [];
  if (percent > 0) options.push(Math.ceil((sessionsTotal * percent) / 100));
  if (sessions > 0) options.push(sessions);
  return options.length ? Math.min(...options) : 0;
}

// The course's claim units, in the course pages' order. `sessions` are the ones this educator may
// claim (covered sessions already taken out); `modules` every module of the course.
function claimUnits(sessions, modules = []) {
  const ordered = [...modules].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  const bySessionOrder = (list) => [...list].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)).map((s) => s.id);
  if (ordered.length <= 1) {
    return [{ key: COURSE_KEY, moduleId: null, moduleName: null, moduleNumber: null, whole: true, sessionIds: courseSessionOrder(sessions, ordered) }];
  }
  const known = new Set(ordered.map((m) => m.id));
  const units = ordered.map((m, i) => ({
    key: m.id,
    moduleId: m.id,
    moduleName: m.name || `Module ${i + 1}`,
    moduleNumber: i + 1,
    whole: false,
    sessionIds: bySessionOrder(sessions.filter((s) => s.moduleId === m.id)),
  }));
  const loose = sessions.filter((s) => !s.moduleId || !known.has(s.moduleId));
  if (loose.length) units.push({ key: OTHER_KEY, moduleId: OTHER_KEY, moduleName: "Other sessions", moduleNumber: null, whole: false, sessionIds: bySessionOrder(loose) });
  return units;
}

// Every session id of the course in the course pages' order (modules in order, each module's
// sessions in order, module-less last) — courses/session-numbering.js's courseOrder.
function courseSessionOrder(sessions, modules = []) {
  const position = new Map([...modules].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)).map((m, i) => [m.id, i]));
  const rank = (s) => (s.moduleId && position.has(s.moduleId) ? position.get(s.moduleId) : Number.MAX_SAFE_INTEGER);
  return [...sessions].map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || (Number(a.s.order) || 0) - (Number(b.s.order) || 0) || a.i - b.i)
    .map(({ s }) => s.id);
}

// What happened to each session on the timetable: the delivered ones (date passed, not
// cancelled — one occurrence each), and the cancelled ones never made up on another date.
function deliveryOf({ courseId, sessions, occurrences, today }) {
  const ids = new Set(sessions.map((s) => s.id));
  const past = occurrences.filter((o) => o.courseId === courseId && ids.has(o.sessionId) && String(o.date).slice(0, 10) <= today);
  const delivered = new Map();
  for (const o of past) if (o.status !== "cancelled" && !delivered.has(o.sessionId)) delivered.set(o.sessionId, { ...o, date: String(o.date).slice(0, 10) });
  const cancelled = new Set(past.filter((o) => o.status === "cancelled" && !delivered.has(o.sessionId)).map((o) => o.sessionId));
  return { delivered, cancelled };
}

// What each delivered session counts for on a way of paying: a session (per session / Base plus),
// its hours (the lesson as it was on the day it ran), or a day — a date counts once for the whole
// course, on the first session that day in course order, so two modules meeting on one day never
// both count it. Plus the averages used for sessions still to come.
function sessionUnitsOf({ rateType, courseId, delivered, order, slots = [], pastSlots = [] }) {
  const courseSlots = slots.filter((s) => s.courseId === courseId);
  const allSlots = [...courseSlots, ...pastSlots.filter((s) => s.courseId === courseId)];
  const hours = new Map();
  for (const [sessionId, o] of delivered) {
    const onDay = allSlots.find((s) => s.dayOfWeek === weekdayOf(o.date) && validOn(s, o.date));
    const slot = onDay || courseSlots[0];
    hours.set(sessionId, slot ? hoursBetween(slot.startTime, slot.endTime) : 0);
  }
  const slotHours = courseSlots.map((s) => hoursBetween(s.startTime, s.endTime)).filter((h) => h > 0);
  const hoursPerSession = slotHours.length ? slotHours.reduce((a, b) => a + b, 0) / slotHours.length : 0;
  const perWeekday = courseSlots.reduce((acc, s) => acc.set(s.dayOfWeek, (acc.get(s.dayOfWeek) || 0) + 1), new Map());
  const sessionsPerDay = Math.max(1, ...perWeekday.values());

  const units = new Map();
  if (rateType === "hourly") for (const [id, h] of hours) units.set(id, h);
  else if (rateType === "daily") {
    const position = new Map(order.map((id, i) => [id, i]));
    const ownerOfDate = new Map();
    for (const [id, o] of delivered) {
      const current = ownerOfDate.get(o.date);
      if (current == null || (position.get(id) ?? Infinity) < (position.get(current) ?? Infinity)) ownerOfDate.set(o.date, id);
    }
    for (const id of delivered.keys()) units.set(id, 0);
    for (const id of ownerOfDate.values()) units.set(id, 1);
  } else for (const id of delivered.keys()) units.set(id, 1);
  return { units, hours, hoursPerSession, sessionsPerDay };
}

// A full claim's deductions, as stored — or, for one sent before deductions were recorded, its
// advanceDeducted spread over the course-wide advances in the order they were made.
function deductionsOf(fullClaims, advances) {
  const legacyLeft = new Map(advances.filter((a) => !a.moduleId).sort(byCreated).map((a) => [a.id, a.amount]));
  const out = new Map();
  for (const claim of [...fullClaims].sort(byCreated)) {
    const stored = parseJson(claim.deductions, null);
    if (Array.isArray(stored)) {
      out.set(claim.id, stored.map((d) => ({ claimId: d.claimId, amount: Number(d.amount) || 0 })));
      for (const d of stored) if (legacyLeft.has(d.claimId)) legacyLeft.set(d.claimId, legacyLeft.get(d.claimId) - (Number(d.amount) || 0));
      continue;
    }
    let need = Number(claim.advanceDeducted) || 0;
    const list = [];
    for (const [id, left] of legacyLeft) {
      if (need <= 0) break;
      const take = Math.min(left, need);
      if (take > 0) {
        list.push({ claimId: id, amount: take });
        legacyLeft.set(id, left - take);
        need -= take;
      }
    }
    out.set(claim.id, list);
  }
  return out;
}

// What each live advance still has to be taken off: its amount less every live full claim's
// deductions from it.
function advancesLeft(claims) {
  const live = claims.filter(isLive);
  const advances = live.filter((c) => c.type === "advance");
  const fulls = live.filter((c) => c.type === "full");
  const used = new Map();
  for (const list of deductionsOf(fulls, advances).values()) {
    for (const d of list) used.set(d.claimId, (used.get(d.claimId) || 0) + d.amount);
  }
  return new Map(advances.map((a) => [a.id, Math.max(0, a.amount - (used.get(a.id) || 0))]));
}

// The sessions live full claims have paid for (or are being reviewed for). A full claim from
// before claims recorded their sessions paid for the whole course as it was.
function claimedSessionIds(claims, allCourseSessionIds = []) {
  const out = new Set();
  for (const c of claims) {
    if (!isLive(c) || c.type !== "full") continue;
    const ids = parseJson(c.sessionIds, null);
    for (const id of Array.isArray(ids) ? ids : allCourseSessionIds) out.add(id);
  }
  return out;
}

// The rate for a way of paying, and why nothing can be claimed on it when that's so.
function rateOf(settings, rateType, learnerCount = 0) {
  const RATE_KEY = { session: "sessionRate", hourly: "hourlyRate", daily: "dailyRate" };
  const RATE_NAME = { session: "session", hourly: "hourly", daily: "daily", base_plus: "Base plus" };
  if (rateType === "base_plus") {
    const baseRate = settings.basePlusSessionRate || null;
    const commissionRate = settings.commissionRate || null;
    const rate = baseRate && commissionRate ? Math.round((baseRate + learnerCount * commissionRate) * 1000) / 1000 : null;
    let unpayable = null;
    if (!baseRate) unpayable = "The Base plus session rate isn't set yet. Ask the admin to set it in Settings → Educator pay.";
    else if (!commissionRate) unpayable = "The Base plus commission per learner isn't set yet. Ask the admin to set it in Settings → Educator pay.";
    return { rate, baseRate, commissionRate, unpayable };
  }
  const rate = settings[RATE_KEY[rateType]] || null;
  return { rate, baseRate: null, commissionRate: null, unpayable: rate ? null : `The ${RATE_NAME[rateType] || rateType} rate isn't set yet. Ask the admin to set it in Settings → Educator pay.` };
}

const money = (amount, currency = "KES") => `${currency === "KES" ? "KSh" : currency} ${wholeShillings(amount).toLocaleString("en-KE")}`;
const sessionsWord = (n) => `${n} ${n === 1 ? "session is" : "sessions are"}`;

// One unit's figures: what it's worth, what's delivered and claimed, and what can be asked for now.
function unitFigures({ unit, multi, rateType, rate, unpayable, settings, units, delivered, cancelled, claimed, live, left, hoursPerSession, sessionsPerDay }) {
  const noun = unit.whole ? "course" : "module";
  const ids = unit.sessionIds;
  const deliveredIds = ids.filter((id) => delivered.has(id));
  const sessionsCancelled = ids.filter((id) => cancelled.has(id)).length;
  const sessionsTotal = ids.length - sessionsCancelled;
  const sessionsDelivered = deliveredIds.length;
  const remaining = Math.max(0, sessionsTotal - sessionsDelivered);
  const unitsIn = (list) => list.reduce((total, id) => total + (units.get(id) || 0), 0);

  const unitsDelivered = roundUnits(unitsIn(deliveredIds));
  const projected = rateType === "hourly" ? remaining * hoursPerSession : rateType === "daily" ? Math.ceil(remaining / sessionsPerDay) : remaining;
  const unitsTotal = roundUnits(unitsDelivered + projected);
  const value = rate ? wholeShillings(unitsTotal * rate) : 0;
  const earnedAmount = rate ? wholeShillings(unitsDelivered * rate) : 0;
  const advanceAmount = wholeShillings((value * settings.advancePercent) / 100);
  if (!unpayable && rateType === "hourly" && sessionsTotal > 0 && unitsTotal <= 0) unpayable = "The timetable has no start and end times for this course, so its hours can't be counted.";

  // This unit's own claims. The whole-course unit owns every claim of the course.
  const own = live.filter((c) => unit.whole || unitKeyOf(c) === unit.key);
  const advances = own.filter((c) => c.type === "advance").sort(byCreated);
  const fulls = own.filter((c) => c.type === "full");
  // A course-wide advance from before module claims, still being used up by them.
  const courseAdvances = multi ? live.filter((c) => c.type === "advance" && !c.moduleId).sort(byCreated) : [];
  const courseAdvanceLeft = courseAdvances.reduce((total, a) => total + (left.get(a.id) || 0), 0);
  // Full claims covering any of this unit's sessions (a course-wide one from before, say).
  // A full claim from before sessions were recorded paid for the whole course.
  const covering = live.filter((c) => c.type === "full" && (() => {
    const paidFor = parseJson(c.sessionIds, null);
    return Array.isArray(paidFor) ? paidFor.some((id) => ids.includes(id)) : ids.length > 0;
  })());

  const unclaimed = deliveredIds.filter((id) => !claimed.has(id));
  const anyClaimed = ids.some((id) => claimed.has(id));
  const claimUnitsCount = roundUnits(unitsIn(unclaimed));
  const gross = rate ? wholeShillings(claimUnitsCount * rate) : 0;
  let room = gross;
  const deductions = [];
  for (const a of [...advances, ...courseAdvances]) {
    const take = Math.min(left.get(a.id) || 0, room);
    if (take > 0) {
      deductions.push({ claimId: a.id, amount: take });
      room -= take;
    }
  }
  const advanceDeducted = gross - room;
  const balance = room;
  const advanceMinSessions = requiredCoverage(settings, sessionsTotal);

  const relevant = [...own, ...courseAdvances, ...covering];
  const pendingAdvance = [...advances, ...courseAdvances].some(isPending);
  const pendingFull = fulls.some(isPending) || covering.some(isPending);
  const paymentWord = unit.whole ? "full payment" : "payment for this module";

  let advanceBlocked = null;
  if (unpayable) advanceBlocked = unpayable;
  else if (sessionsTotal === 0) advanceBlocked = `This ${noun} has no sessions yet.`;
  else if (fulls.length || anyClaimed) advanceBlocked = unit.whole ? "The full payment has already been requested for this course." : "The payment for this module has already been requested.";
  else if (advances.length) advanceBlocked = `An advance has already been requested for this ${noun}.`;
  else if (courseAdvanceLeft > 0) advanceBlocked = `Your course advance has ${money(courseAdvanceLeft, settings.currency)} still to be taken off your module payments, so no module advance can be asked for yet.`;
  else if (remaining === 0) advanceBlocked = unit.whole ? "Every session is delivered. Request the full payment instead." : "Every session of this module is delivered. Request the module payment instead.";
  else if (advanceMinSessions >= sessionsTotal) advanceBlocked = `An advance needs ${advanceMinSessions} delivered sessions and this ${noun} has ${sessionsTotal}. Request the ${unit.whole ? "full" : "module"} payment once it's delivered.`;
  else if (sessionsDelivered < advanceMinSessions) {
    const toGo = advanceMinSessions - sessionsDelivered;
    advanceBlocked = `An advance opens once ${advanceMinSessions} of this ${noun}'s ${sessionsTotal} sessions ${advanceMinSessions === 1 ? "is" : "are"} delivered. ${toGo} more to go.`;
  }

  let fullBlocked = null;
  if (unpayable) fullBlocked = unpayable;
  else if (sessionsTotal === 0) fullBlocked = `This ${noun} has no sessions yet.`;
  else if (pendingFull) fullBlocked = `Your ${paymentWord === "full payment" ? "full payment" : "payment"} request for this ${noun} is being reviewed.`;
  else if (pendingAdvance) fullBlocked = `Your advance for this ${noun} is still being reviewed.`;
  else if (remaining > 0) fullBlocked = `${sessionsWord(remaining)} still to be delivered${unit.whole ? "" : " in this module"}.`;
  else if (unclaimed.length === 0) fullBlocked = fulls.length || anyClaimed ? (unit.whole ? "The full payment has already been requested for this course." : "The payment for this module has already been requested.") : `Nothing is left to claim for this ${noun}.`;
  else if (gross <= 0) fullBlocked = `Nothing is left to claim for this ${noun}.`;

  let stage = "not_started";
  if (relevant.some(isPending)) stage = "in_review";
  else if (!fullBlocked) stage = "ready";
  else if (sessionsTotal > 0 && remaining === 0 && unclaimed.length === 0 && (fulls.length || covering.length)) {
    stage = [...fulls, ...covering].every((c) => c.status === "paid") ? "paid" : "approved";
  } else if (sessionsDelivered > 0) stage = "in_progress";

  const sum = (list) => list.reduce((total, c) => total + c.amount, 0);
  return {
    key: unit.key,
    moduleId: unit.moduleId,
    moduleName: unit.moduleName,
    moduleNumber: unit.moduleNumber,
    whole: unit.whole,
    sessionIds: ids,
    unitsTotal,
    unitsDelivered,
    sessionsTotal,
    sessionsDelivered,
    sessionsCancelled,
    value,
    earnedAmount,
    advanceAmount,
    advanceMinSessions,
    advanceRequested: sum(advances),
    // The day its latest delivered session ran (for "ready to claim" notices).
    lastDeliveredOn: deliveredIds.map((id) => delivered.get(id).date).sort().pop() || null,
    // What a full claim sent now would pay for: these sessions, at these units, less these advances.
    claimSessionIds: unclaimed,
    claimUnits: claimUnitsCount,
    claimGross: gross,
    advanceDeducted,
    deductions,
    balance,
    courseAdvanceLeft,
    claimedAmount: sum(own),
    paidAmount: sum(own.filter((c) => c.status === "paid")),
    canRequestAdvance: !advanceBlocked,
    advanceBlocked,
    canRequestFull: !fullBlocked,
    fullBlocked,
    stage,
    // Topping up: a module already paid that has a session added since.
    topUp: !fullBlocked && (fulls.length > 0 || anyClaimed),
  };
}

const STAGE_RANK = ["in_review", "ready", "in_progress", "approved", "paid", "not_started"];

// Where a whole course stands, from its units.
function courseStage(units) {
  const withSessions = units.filter((u) => u.sessionsTotal > 0);
  if (!withSessions.length) return "not_started";
  if (withSessions.some((u) => u.stage === "in_review")) return "in_review";
  if (withSessions.some((u) => u.stage === "ready")) return "ready";
  if (withSessions.every((u) => u.stage === "paid")) return "paid";
  if (withSessions.every((u) => u.stage === "paid" || u.stage === "approved")) return "approved";
  if (withSessions.some((u) => u.stage !== "not_started")) return "in_progress";
  return "not_started";
}

// Everything money-related about one (educator, class, course) on one way of paying: the course's
// figures (totals of its units) and each unit's.
function courseFigures({ course, sessions, modules = [], occurrences, slots = [], pastSlots = [], settings, claims: allClaims, rateType = "session", learnerCount = 0, today }) {
  // Only course claims count here (never mentor-session or cover claims).
  const claims = allClaims.filter((c) => c.type === "advance" || c.type === "full");
  const units = claimUnits(sessions, modules);
  const multi = units.length > 1 || !units[0].whole;
  const order = courseSessionOrder(sessions, modules);
  const { delivered, cancelled } = deliveryOf({ courseId: course.id, sessions, occurrences, today });
  const counted = sessionUnitsOf({ rateType, courseId: course.id, delivered, order, slots, pastSlots });
  const { rate, baseRate, commissionRate, unpayable } = rateOf(settings, rateType, learnerCount);
  const live = claims.filter(isLive);
  const left = advancesLeft(claims);
  const claimed = claimedSessionIds(claims, sessions.map((s) => s.id));

  const unitRows = units.map((unit) => unitFigures({
    unit, multi, rateType, rate, unpayable, settings, units: counted.units, delivered, cancelled, claimed, live, left,
    hoursPerSession: counted.hoursPerSession, sessionsPerDay: counted.sessionsPerDay,
  }));
  const total = (key) => unitRows.reduce((sum, u) => sum + (u[key] || 0), 0);
  const single = unitRows.length === 1 ? unitRows[0] : null;
  const basePlus = rateType === "base_plus";
  const firstOpen = unitRows.find((u) => u.canRequestFull || u.canRequestAdvance);
  const hours = [...counted.hours.values()].reduce((a, b) => a + b, 0);
  const claimedAmount = live.reduce((sum, c) => sum + c.amount, 0);

  return {
    currency: settings.currency,
    rateType,
    rate,
    // Kept for screens that still read the session-only names. For Base plus it's the base.
    sessionRate: basePlus ? baseRate : rate,
    ...(basePlus ? { baseRate, commissionRate, learnerCount } : {}),
    advancePercent: settings.advancePercent,
    byModule: multi,
    units: unitRows,
    unitsTotal: roundUnits(total("unitsTotal")),
    unitsDelivered: roundUnits(total("unitsDelivered")),
    sessionsTotal: total("sessionsTotal"),
    sessionsDelivered: total("sessionsDelivered"),
    sessionsCancelled: total("sessionsCancelled"),
    courseAmount: total("value"),
    earnedAmount: total("earnedAmount"),
    claimedAmount,
    paidAmount: live.filter((c) => c.status === "paid").reduce((sum, c) => sum + c.amount, 0),
    hours: Math.round(hours * 10) / 10,
    readyUnits: unitRows.filter((u) => u.canRequestFull).length,
    // A course claimed whole reads as before; a course claimed by module sums its modules.
    advanceAmount: single ? single.advanceAmount : total("advanceAmount"),
    advanceMinSessions: single ? single.advanceMinSessions : null,
    advanceRequested: total("advanceRequested"),
    balance: single ? single.balance : Math.max(0, total("value") - claimedAmount),
    canRequestAdvance: unitRows.some((u) => u.canRequestAdvance),
    canRequestFull: unitRows.some((u) => u.canRequestFull),
    advanceBlocked: single ? single.advanceBlocked : firstOpen ? null : unitRows[0]?.advanceBlocked || null,
    fullBlocked: single ? single.fullBlocked : firstOpen ? null : unitRows.find((u) => u.sessionsTotal > 0)?.fullBlocked || unitRows[0]?.fullBlocked || null,
    stage: courseStage(unitRows),
  };
}

module.exports = {
  PENDING, COURSE_KEY, OTHER_KEY, STAGE_RANK,
  unitKeyOf, liveKeyOf, moduleLabel, claimUnits, courseSessionOrder, deliveryOf, sessionUnitsOf, deductionsOf, advancesLeft, claimedSessionIds,
  requiredCoverage, rateOf, unitFigures, courseStage, courseFigures, parseJson, hoursBetween, weekdayOf,
};
