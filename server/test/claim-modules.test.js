const test = require("node:test");
const assert = require("node:assert/strict");

// Educator claims by module (4 Dec 2026) — modules/claims/claim.rules.js.
const R = require("../src/modules/claims/claim.rules");

const TODAY = "2026-12-04";
const course = { id: "c1" };
const settings = { sessionRate: 1000, hourlyRate: 600, dailyRate: 2000, basePlusSessionRate: null, commissionRate: null, advancePercent: 30, advanceCoveragePercent: 0, advanceCoverageSessions: 0, currency: "KES" };
const twoModules = [{ id: "m1", name: "Foundations", order: 1 }, { id: "m2", name: "Game Creators", order: 2 }];
// 4 sessions in each module.
const sessionsOf = (modules = twoModules, per = 4) => modules.flatMap((m) => Array.from({ length: per }, (_, i) => ({ id: `${m.id}s${i + 1}`, courseId: "c1", moduleId: m.id, order: i + 1 })));
// The first `count` sessions in course order ran on consecutive days.
const ran = (sessions, count, extra = {}) => sessions.slice(0, count).map((s, i) => ({ courseId: "c1", sessionId: s.id, date: `2026-11-${String(i + 1).padStart(2, "0")}`, status: "taught", ...extra[s.id] }));

let n = 0;
const claim = (fields) => ({ id: `k${++n}`, status: "pending_admin", amount: 0, createdAt: `2026-11-20T00:00:0${n % 10}`, ...fields });

const figures = ({ sessions = sessionsOf(), modules = twoModules, delivered = 0, claims = [], rateType = "session", extra = {}, s = {} } = {}) =>
  R.courseFigures({ course, sessions, modules, occurrences: ran(sessions, delivered, extra), slots: [], settings: { ...settings, ...s }, claims, rateType, today: TODAY });

test("a course with one module (or none) is claimed whole", () => {
  const one = [{ id: "m1", name: "Only", order: 1 }];
  const f = figures({ sessions: sessionsOf(one), modules: one, delivered: 4 });
  assert.equal(f.byModule, false);
  assert.equal(f.units.length, 1);
  assert.equal(f.units[0].key, "course");
  assert.equal(f.units[0].whole, true);
  assert.equal(f.canRequestFull, true);
  assert.equal(f.balance, 4000);
  const none = figures({ sessions: sessionsOf(one).map((x) => ({ ...x, moduleId: null })), modules: [], delivered: 2 });
  assert.equal(none.units[0].key, "course");
});

test("a course with two modules is claimed one module at a time", () => {
  const f = figures({ delivered: 4 });
  assert.equal(f.byModule, true);
  assert.deepEqual(f.units.map((u) => [u.key, u.moduleName, u.moduleNumber]), [["m1", "Foundations", 1], ["m2", "Game Creators", 2]]);
  const [m1, m2] = f.units;
  assert.equal(m1.canRequestFull, true);
  assert.equal(m1.balance, 4000);
  assert.equal(m1.stage, "ready");
  assert.equal(m2.canRequestFull, false);
  assert.match(m2.fullBlocked, /4 sessions are still to be delivered in this module/);
  assert.equal(f.courseAmount, 8000);
  assert.equal(f.stage, "ready");
  assert.equal(f.readyUnits, 1);
});

test("sessions in no module form their own unit", () => {
  const sessions = [...sessionsOf(), { id: "x1", courseId: "c1", moduleId: null, order: 1 }];
  const f = figures({ sessions });
  assert.deepEqual(f.units.map((u) => u.key), ["m1", "m2", "other"]);
  assert.equal(f.units[2].moduleName, "Other sessions");
});

test("an advance per module, counted within the module", () => {
  const f = figures({ delivered: 1, s: { advanceCoverageSessions: 2 } });
  const [m1, m2] = f.units;
  assert.equal(m1.advanceAmount, 1200, "30% of the module's 4,000");
  assert.equal(m1.canRequestAdvance, false);
  assert.match(m1.advanceBlocked, /once 2 of this module's 4 sessions are delivered. 1 more to go/);
  assert.match(m2.advanceBlocked, /2 more to go/);
  assert.equal(figures({ delivered: 2, s: { advanceCoverageSessions: 2 } }).units[0].canRequestAdvance, true);
});

test("the module's advance comes off its payment, never another module's", () => {
  const adv = claim({ type: "advance", moduleId: "m1", amount: 1200, status: "paid" });
  const f = figures({ delivered: 8, claims: [adv] });
  const [m1, m2] = f.units;
  assert.equal(m1.balance, 2800);
  assert.deepEqual(m1.deductions, [{ claimId: adv.id, amount: 1200 }]);
  assert.match(m1.advanceBlocked, /already been requested/);
  assert.equal(m2.balance, 4000);
  assert.equal(m2.advanceDeducted, 0);
});

test("a pending advance holds the module's payment; modules in any order", () => {
  const adv = claim({ type: "advance", moduleId: "m2", amount: 1200 });
  const f = figures({ delivered: 8, claims: [adv] });
  assert.match(f.units[1].fullBlocked, /advance for this module is still being reviewed/);
  assert.equal(f.units[1].stage, "in_review");
  assert.equal(f.units[0].canRequestFull, true, "module 1 isn't held by module 2's advance");
});

test("a claimed module's sessions are never paid twice; a session added later is a top-up", () => {
  const sessions = sessionsOf();
  const full = claim({ type: "full", moduleId: "m1", amount: 4000, status: "paid", sessionIds: ["m1s1", "m1s2", "m1s3", "m1s4"] });
  const before = figures({ sessions, delivered: 4, claims: [full] });
  assert.equal(before.units[0].canRequestFull, false);
  assert.equal(before.units[0].stage, "paid");
  // A fifth session added to module 1 and taught.
  const more = [...sessions.slice(0, 4), { id: "m1s5", courseId: "c1", moduleId: "m1", order: 5 }, ...sessions.slice(4)];
  const after = R.courseFigures({ course, sessions: more, modules: twoModules, occurrences: ran(more, 5), slots: [], settings, claims: [full], rateType: "session", today: TODAY });
  const m1 = after.units[0];
  assert.equal(m1.canRequestFull, true);
  assert.equal(m1.topUp, true);
  assert.deepEqual(m1.claimSessionIds, ["m1s5"]);
  assert.equal(m1.balance, 1000);
});

test("a course-wide advance from before is taken off module payments in order until used up", () => {
  const legacy = claim({ type: "advance", moduleId: null, amount: 2400, status: "paid" });
  const f = figures({ delivered: 8, claims: [legacy] });
  // No module advance while it's being used up.
  assert.match(figures({ delivered: 1, claims: [legacy] }).units[1].advanceBlocked, /still to be taken off your module payments/);
  // Whichever module is claimed first takes it (here: module 2).
  assert.equal(f.units[1].balance, 1600);
  const m2Paid = claim({ type: "full", moduleId: "m2", amount: 1600, status: "approved", sessionIds: ["m2s1", "m2s2", "m2s3", "m2s4"], deductions: [{ claimId: legacy.id, amount: 2400 }], advanceDeducted: 2400 });
  const next = figures({ delivered: 8, claims: [legacy, m2Paid] });
  assert.equal(next.units[0].balance, 4000, "nothing of it left for module 1");
  assert.equal(next.units[0].courseAdvanceLeft, 0);
});

test("a course-wide advance bigger than one module is spread over two", () => {
  const legacy = claim({ type: "advance", moduleId: null, amount: 5000, status: "paid" });
  const first = figures({ delivered: 8, claims: [legacy] }).units[0];
  assert.equal(first.advanceDeducted, 4000);
  assert.equal(first.balance, 0);
  assert.equal(first.canRequestFull, true, "it still closes the module, at nothing to pay");
  const m1 = claim({ type: "full", moduleId: "m1", amount: 0, status: "paid", sessionIds: ["m1s1", "m1s2", "m1s3", "m1s4"], deductions: [{ claimId: legacy.id, amount: 4000 }], advanceDeducted: 4000 });
  assert.equal(figures({ delivered: 8, claims: [legacy, m1] }).units[1].balance, 3000);
});

test("a whole-course full claim from before (no sessions recorded) covers every session", () => {
  const old = claim({ type: "full", moduleId: null, amount: 8000, status: "paid", sessionIds: null });
  const f = figures({ delivered: 8, claims: [old] });
  assert.ok(f.units.every((u) => !u.canRequestFull && u.stage === "paid"));
  assert.equal(f.stage, "paid");
});

test("an older full claim's advanceDeducted is matched to the course advance", () => {
  const one = [{ id: "m1", name: "Only", order: 1 }];
  const sessions = sessionsOf(one);
  const adv = claim({ type: "advance", moduleId: null, amount: 1200, status: "paid" });
  const full = claim({ type: "full", moduleId: null, amount: 2800, advanceDeducted: 1200, status: "paid", sessionIds: sessions.map((s) => s.id) });
  assert.equal(R.advancesLeft([adv, full]).get(adv.id), 0);
});

test("a declined claim frees its sessions and its advance", () => {
  const adv = claim({ type: "advance", moduleId: "m1", amount: 1200, status: "rejected" });
  const full = claim({ type: "full", moduleId: "m1", amount: 4000, status: "rejected", sessionIds: ["m1s1", "m1s2", "m1s3", "m1s4"] });
  const m1 = figures({ delivered: 8, claims: [adv, full] }).units[0];
  assert.equal(m1.canRequestFull, true);
  assert.equal(m1.balance, 4000);
});

test("the way of paying: a day counts once even when two modules meet on it", () => {
  const sessions = sessionsOf(twoModules, 2);
  // m1s1 on 1 Nov; m1s2 and m2s1 both on 2 Nov; m2s2 on 3 Nov.
  const occurrences = [["m1s1", "01"], ["m1s2", "02"], ["m2s1", "02"], ["m2s2", "03"]].map(([sessionId, d]) => ({ courseId: "c1", sessionId, date: `2026-11-${d}`, status: "taught" }));
  const f = R.courseFigures({ course, sessions, modules: twoModules, occurrences, slots: [], settings, claims: [], rateType: "daily", today: TODAY });
  assert.equal(f.units[0].unitsDelivered, 2);
  assert.equal(f.units[1].unitsDelivered, 1, "2 Nov already counted for module 1");
  assert.equal(f.unitsDelivered, 3);
});

test("hourly: each module counts its own sessions' hours", () => {
  const sessions = sessionsOf(twoModules, 2);
  const slots = [{ courseId: "c1", dayOfWeek: "sunday", startTime: "09:00", endTime: "11:00" }, { courseId: "c1", dayOfWeek: "monday", startTime: "09:00", endTime: "10:30" }];
  // 1 Nov 2026 is a Sunday, 2 Nov a Monday.
  const f = R.courseFigures({ course, sessions, modules: twoModules, occurrences: ran(sessions, 2), slots, settings, claims: [], rateType: "hourly", today: TODAY });
  assert.equal(f.units[0].unitsDelivered, 3.5);
  assert.equal(f.units[0].claimGross, 2100);
});

test("a liveKey per unit and kind", () => {
  assert.equal(R.liveKeyOf({ teacherId: "t", classId: "k", courseId: "c", unitKey: "m1", type: "full" }), "t|k|c|m1|full");
  assert.equal(R.liveKeyOf({ teacherId: "t", classId: "k", courseId: "c", type: "advance" }), "t|k|c|course|advance");
});
