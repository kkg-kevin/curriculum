const test = require("node:test");
const assert = require("node:assert/strict");

// The educator dashboard's rules (modules/teacher-dashboard/teacher-dashboard.rules.js): where a
// lesson is against the clock, which registers are missing, how far a class is through a course.
const R = require("../src/modules/teacher-dashboard/teacher-dashboard.rules");

const now = { date: "2026-12-03", minutes: 10 * 60 }; // Thursday 10:00, Kenyan time
const lesson = (over = {}) => ({ classId: "c1", courseId: "k1", sessionId: "s1", date: "2026-12-03", startTime: "09:00", endTime: "10:30", ...over });

test("kenyaNow is UTC+3 whatever the server's zone", () => {
  assert.deepEqual(R.kenyaNow(new Date("2026-12-03T22:30:00Z")), { date: "2026-12-04", minutes: 90 });
});

test("weekOf runs Monday to Sunday", () => {
  const week = R.weekOf("2026-12-03");
  assert.equal(week[0], "2026-11-30");
  assert.equal(week[6], "2026-12-06");
  assert.equal(R.weekOf("2026-12-06")[0], "2026-11-30"); // a Sunday stays in its week
});

test("lessonState follows the clock", () => {
  assert.equal(R.lessonState(lesson(), now), "on_now");
  assert.equal(R.lessonState(lesson({ startTime: "08:00", endTime: "09:30" }), now), "done");
  assert.equal(R.lessonState(lesson({ startTime: "10:10", endTime: "11:00" }), now), "soon");
  assert.equal(R.lessonState(lesson({ startTime: "11:00", endTime: "12:00" }), now), "later");
  assert.equal(R.lessonState(lesson({ date: "2026-12-02" }), now), "done");
  assert.equal(R.lessonState(lesson({ date: "2026-12-04" }), now), "later");
  // No end time: an hour.
  assert.equal(R.lessonState(lesson({ startTime: "09:30", endTime: null }), now), "on_now");
});

test("attendanceGaps asks only for lessons that have started, with learners, not covered by someone else", () => {
  const learnerCount = new Map([["c1", 5], ["c2", 0], ["c3", 4]]);
  const events = [
    lesson(), // on now, no register: asked
    lesson({ startTime: "14:00", endTime: "15:00", sessionId: "s2" }), // same class, same day: one register
    lesson({ classId: "c1", date: "2026-12-01" }), // earlier this week, register taken
    lesson({ classId: "c2" }), // no learners
    lesson({ classId: "c3", startTime: "11:00", endTime: "12:00" }), // hasn't started
    lesson({ classId: "c3", date: "2026-11-25" }), // covered by someone else
    lesson({ classId: "c3", date: "2026-11-26", cover: { status: "pending", coverTeacherId: "t2" } }), // a cover only asked: still ours
    lesson({ classId: "c3", date: "2026-11-10" }), // older than the lookback
    lesson({ classId: "c3", date: "2026-11-27" }), // closed as not marked
  ];
  events[5].cover = { status: "accepted", coverTeacherId: "t2" };
  const gaps = R.attendanceGaps(events, {
    now, teacherId: "t1", learnerCount,
    taken: new Set(["c1|2026-12-01"]), closed: new Set(["c3|2026-11-27"]),
  });
  assert.deepEqual(gaps.map((g) => `${g.classId}|${g.date}`), ["c3|2026-11-26", "c1|2026-12-03"]);
});

test("courseProgress counts the furthest session placed so far, in course order", () => {
  const order = ["a", "b", "c", "d"];
  const events = [
    lesson({ sessionId: "a", date: "2026-11-20" }),
    lesson({ sessionId: "b", date: "2026-11-27" }),
    lesson({ sessionId: "c", date: "2026-12-03", startTime: "11:00" }), // later today: not yet
    lesson({ sessionId: "d", date: "2026-12-10" }),
  ];
  assert.deepEqual(R.courseProgress(order, events, now), { done: 2, total: 4 });
  assert.deepEqual(R.courseProgress(order, [], now), { done: 0, total: 4 });
});

test("daysWaiting is whole days", () => {
  const at = new Date("2026-12-03T10:00:00Z");
  assert.equal(R.daysWaiting("2026-12-01T09:00:00Z", at), 2);
  assert.equal(R.daysWaiting(null, at), 0);
});
