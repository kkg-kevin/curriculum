// The educator dashboard's rules (3 Dec 2026): pure, no database, tested in
// test/teacher-dashboard.test.js. Dates are Kenyan calendar dates ("YYYY-MM-DD"), times "HH:MM".

// How long before a lesson it counts as "starting soon" (the Join button goes live then too, as
// OnlineClass does).
const SOON_MINUTES = 15;
// How far back a session with no attendance is still asked for. Sessions older than this are
// closed as "not marked" by the timetable (session-occurrence.service.js), so they stop asking.
const ATTENDANCE_LOOKBACK_DAYS = 14;

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

// Now on the Kenyan clock (UTC+3), whatever the server's time zone.
function kenyaNow(now = new Date()) {
  const k = new Date(now.getTime() + 3 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return { date: `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`, minutes: k.getUTCHours() * 60 + k.getUTCMinutes() };
}

function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Monday to Sunday of the week holding `day`.
function weekOf(day) {
  const d = new Date(`${day}T00:00:00Z`);
  const fromMonday = (d.getUTCDay() + 6) % 7;
  const monday = addDays(day, -fromMonday);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

// Where a lesson is against the clock: done, on now, starting soon or later. A day gone by is done.
function lessonState(event, now) {
  if (event.date < now.date) return "done";
  if (event.date > now.date) return "later";
  const start = toMinutes(event.startTime);
  const end = event.endTime ? toMinutes(event.endTime) : start + 60;
  if (now.minutes >= end) return "done";
  if (now.minutes >= start) return "on_now";
  if (start - now.minutes <= SOON_MINUTES) return "soon";
  return "later";
}

// Has the lesson started (attendance can be taken)?
const hasStarted = (event, now) => event.date < now.date || (event.date === now.date && toMinutes(event.startTime) <= now.minutes);

// Someone else is teaching it: a cover they accepted. A cover still waiting is still ours.
const coveredByOther = (event, teacherId) => !!(event.cover && event.cover.status === "accepted" && event.cover.coverTeacherId && event.cover.coverTeacherId !== teacherId);

// Sessions that have started, in the last ATTENDANCE_LOOKBACK_DAYS, with no attendance for the
// class that day. Only classes with learners; never one someone else is covering; never a day the
// timetable has already closed as not marked. One row per class and day (two lessons of one
// class on one day share a register), oldest first.
//   taken: Set of "classId|date" with attendance;  closed: Set of "classId|date" closed as not marked
//   learnerCount: Map classId → active learners
function attendanceGaps(events, { now, teacherId, taken, closed = new Set(), learnerCount }) {
  const since = addDays(now.date, -ATTENDANCE_LOOKBACK_DAYS);
  const out = new Map();
  for (const e of events) {
    if (e.date < since || !hasStarted(e, now)) continue;
    if (coveredByOther(e, teacherId)) continue;
    if (!(learnerCount.get(e.classId) > 0)) continue;
    const key = `${e.classId}|${e.date}`;
    if (taken.has(key) || closed.has(key) || out.has(key)) continue;
    out.set(key, e);
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || toMinutes(a.startTime) - toMinutes(b.startTime));
}

// How far a class is through a course: the last session placed on or before today, counted in
// the course's order (session ids in course order). { done, total } — done 0 before it starts.
function courseProgress(orderedSessionIds, events, now) {
  const total = orderedSessionIds.length;
  const position = new Map(orderedSessionIds.map((id, i) => [id, i + 1]));
  let done = 0;
  for (const e of events) {
    if (!hasStarted(e, now)) continue;
    const at = position.get(e.sessionId) || 0;
    if (at > done) done = at;
  }
  return { done: Math.min(done, total), total };
}

// Days a piece of work has waited (a whole number, 0 = today).
function daysWaiting(since, now = new Date()) {
  if (!since) return 0;
  return Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 86400000));
}

module.exports = {
  SOON_MINUTES, ATTENDANCE_LOOKBACK_DAYS,
  toMinutes, kenyaNow, addDays, weekOf, lessonState, hasStarted, coveredByOther, attendanceGaps, courseProgress, daysWaiting,
};
