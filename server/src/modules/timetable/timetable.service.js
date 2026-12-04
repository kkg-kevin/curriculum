const TimetableModel = require("./timetable.model");
const CourseScheduleModel = require("./course-schedule.model");
const SessionSkipModel = require("./session-skip.model");
const RoomModel = require("../rooms/room.model");
const SessionModel = require("../courses/session.model");
const { sessionNumbering, placeFields } = require("../courses/session-numbering");
const CourseModel = require("../courses/course.model");
const ClassModel = require("../classes/class.model");
const LearningHubModel = require("../learning-hubs/learning-hub.model");
const ClassCourseTeacherLinkModel = require("../classes/class-course-teacher-link.model");
const TeacherAvailabilityModel = require("../teachers/teacher-availability.model");
const LearnerHubLinkModel = require("../learners/learner-hub-link.model");
const LearnerModel = require("../learners/learner.model");
const TeacherModel = require("../teachers/teacher.model");
const CurriculumModel = require("../curriculum/curriculum.model");
const BootcampHubService = require("../bootcamps/bootcamp-hub.service");
const CompetitionHubService = require("../competitions/competition-hub.service");
const AcademicYearVersionModel = require("../curriculum/academic-years/academic-year-versions.model");
const AttendanceModel = require("../attendance/attendance.model");
const ReportService = require("../reports/report.service");
const SessionOccurrenceService = require("./session-occurrence.service");
const SessionOccurrenceModel = require("./session-occurrence.model");
const { DAYS_OF_WEEK } = require("./timetable.validation");
const { insideStatedHours } = require("../mentor-bookings/availability.rules");
const TimetableVersionModel = require("./timetable-version.model");
const TimetableNotifications = require("./timetable.notifications");
const { slotForDate, validOn, addDaysTo, windowsMeet } = require("./timetable.rules");
const { todayInKenya } = require("../checkins/checkin.dates");
const db = require("../../config/db");

function notFound(message) {
  const err = new Error(message);
  err.statusCode = 404;
  throw err;
}

function conflictError(message) {
  const err = new Error(message);
  err.statusCode = 409;
  throw err;
}

function timesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

// A slot's teacherId is an optional override (see baseSlotSchema in timetable.validation.js) —
// when unset, the slot's actual teacher is whichever educator(s) are linked to that (classId,
// courseId) pair via class-course-teacher-link.model.js (same resolution TimetablePage.jsx's own
// resolveTeacherLabel and getSessionSummary already use). A slot can therefore imply more than
// one teacher (co-teachers) or none at all (course not yet assigned to anyone) — returns every
// id that actually counts as "teaching this slot" either way.
async function resolveEffectiveTeacherIds(classId, courseId, explicitTeacherId) {
  if (explicitTeacherId) return [explicitTeacherId];
  const links = await ClassCourseTeacherLinkModel.findByClassId(classId);
  return links.filter((l) => l.courseId === courseId).map((l) => l.teacherId);
}

// What a lesson at this day and time would clash with: the same class, the same room, or the same
// *effective* teacher — resolved via resolveEffectiveTeacherIds above, not just a raw teacherId
// match, since most slots identify their teacher through the course assignment. Two different
// classes/teachers can otherwise happily share a time. Old versions of a lesson still in force on
// or after `validFrom` count too. excludeId skips the lesson being edited (and its own old versions).
// "YYYY-MM-DD" from whatever a date field holds (a DATE string, an ISO date-time, a Date), else
// null. Bootcamp / competition dates are text columns: a value the calendar can't read must never
// quietly lift the cap (toUtcMs on a bad string gives NaN, and every comparison with NaN is false).
function dayOf(v) {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

// The dates a class's programme runs (4 Dec 2026): its bootcamp run, else its competition, as
// { from, to }; null when it isn't one (or the run has no dates). The one answer every calendar,
// clash check and start-date check uses.
async function programmeWindow(classId) {
  const w = (await BootcampHubService.getDateWindowForClass(classId)) || (await CompetitionHubService.getDateWindowForClass(classId));
  const from = dayOf(w?.startDate);
  const to = dayOf(w?.endDate);
  return from && to ? { from, to } : null;
}

async function classWindow(classId, cache) {
  if (!cache.has(classId)) cache.set(classId, programmeWindow(classId));
  return cache.get(classId);
}

async function findClashes({ classId, courseId, teacherId, roomId, dayOfWeek, startTime, endTime, excludeId, validFrom = null }) {
  const since = validFrom || todayInKenya();
  const [current, ending] = await Promise.all([
    TimetableModel.findAll({ dayOfWeek }),
    TimetableVersionModel.findEndingOnDay(dayOfWeek, since),
  ]);
  const rows = [...current.filter((s) => s.id !== excludeId), ...ending.filter((v) => v.slotId !== excludeId)];
  const timed = rows.filter((s) => timesOverlap(startTime, endTime, s.startTime, s.endTime));
  // Only lessons whose classes meet on dates this one will: an ended run's lessons don't block the
  // next run's (same educators, rooms and times — 26 Nov 2026).
  const windows = new Map();
  const own = await classWindow(classId, windows);
  const ownDates = { from: own?.from && own.from > since ? own.from : since, to: own?.to || null };
  const overlapping = [];
  for (const s of timed) {
    // eslint-disable-next-line no-await-in-loop
    if (s.classId === classId || windowsMeet(ownDates, await classWindow(s.classId, windows))) overlapping.push(s);
  }
  const classClash = overlapping.find((s) => s.classId === classId) || null;
  // A room is one physical resource — any two overlapping lessons sharing it clash, whoever teaches.
  const roomClash = roomId ? overlapping.find((s) => s.roomId === roomId) || null : null;
  const teacherClashes = [];
  const mine = await resolveEffectiveTeacherIds(classId, courseId, teacherId);
  if (mine.length) {
    for (const s of overlapping.filter((x) => x.classId !== classId)) {
      const theirs = await resolveEffectiveTeacherIds(s.classId, s.courseId, s.teacherId);
      for (const id of theirs) if (mine.includes(id)) teacherClashes.push({ teacherId: id, slot: s });
    }
  }
  return { classClash, roomClash, teacherClashes };
}

async function hasConflict(data) {
  const { classClash, roomClash, teacherClashes } = await findClashes(data);
  return !!classClash || !!roomClash || teacherClashes.length > 0;
}

const assertTimes = ({ startTime, endTime }) => {
  if (startTime >= endTime) {
    const err = new Error("End time must be after start time");
    err.statusCode = 400;
    throw err;
  }
};

// The calendar places one session per course per day, so a second time for the same course on the
// same day would be saved and then silently ignored. It's refused instead.
async function assertOneTimePerDay({ classId, courseId, dayOfWeek }, excludeId = null) {
  const sameDay = await TimetableModel.findAll({ classId, dayOfWeek });
  if (sameDay.some((s) => s.courseId === courseId && s.id !== excludeId)) {
    conflictError(`This course already has a time on ${dayOfWeek.charAt(0).toUpperCase()}${dayOfWeek.slice(1)} in this class. Change that one instead.`);
  }
}

// The first date a change applies: the date chosen (today or later), else tomorrow, so a session
// that may already have run today stays as it was.
function applyDate(applyFrom) {
  const today = todayInKenya();
  if (!applyFrom) return addDaysTo(today, 1);
  if (applyFrom < today) {
    const err = new Error("A change can't start in the past. To fix a wrong time, choose to correct past sessions too.");
    err.statusCode = 400;
    throw err;
  }
  return applyFrom;
}

// Whether this version of a lesson has had dates before `from`: only then is there a past to keep.
async function ranBefore(slot, from) {
  const anchor = await CourseScheduleModel.findOne(slot.classId, slot.courseId);
  if (!anchor?.startDate || String(anchor.startDate).slice(0, 10) >= from) return false;
  return !slot.validFrom || String(slot.validFrom).slice(0, 10) < from;
}

const oldVersion = (slot, validTo, changedBy) => ({
  slotId: slot.id, classId: slot.classId, courseId: slot.courseId, teacherId: slot.teacherId || null, roomId: slot.roomId || null,
  dayOfWeek: slot.dayOfWeek, startTime: slot.startTime, endTime: slot.endTime,
  validFrom: slot.validFrom ? String(slot.validFrom).slice(0, 10) : null, validTo, changedBy: changedBy || null,
});

const tellPeople = (change) => setImmediate(() => TimetableNotifications.lessonChanged(change)
  .catch((err) => console.error("[timetable] could not tell people about a change:", err.message)));

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_BY_INDEX = { 0: "sunday", 1: "monday", 2: "tuesday", 3: "wednesday", 4: "thursday", 5: "friday", 6: "saturday" };

// All date math below treats "YYYY-MM-DD" as a plain calendar date, walked in UTC so it can never
// drift a day off depending on the server's local timezone.
function toUtcMs(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
function fromUtcMs(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
function weekdayOf(dateStr) {
  return WEEKDAY_BY_INDEX[new Date(toUtcMs(dateStr)).getUTCDay()];
}

// A class's academic-calendar terms/breaks are resolved fresh on every read rather than cached
// or duplicated anywhere, same "nothing persisted" approach as the rest of this engine — so
// scheduling always reflects whatever the two date sources below currently say, with nothing to
// keep in sync. `curriculum.periods` itself never enters into this: it only ever holds period
// *names* (set on the curriculum's Structure step, used to scaffold the course-structure content
// by period) and never gets real dates written onto it by anything in the app.
//
// - A class created by a bootcamp/competition hub-offering runs on that offering's PARENT
//   bootcamp/competition's own startDate/endDate (uniform across every hub it runs at), not an
//   academic-year cycle. Checked first: those dates are the more specific signal, and such a
//   class's curriculum may legitimately also have a published Academic Year (every curriculum
//   can, now that there's no separate "Event curriculum" concept).
// - Every other curriculum's real period dates+breaks live on whichever Academic Year version is
//   currently published for it (see academic-years.service.js) — that's the one and only source
//   with actual dates a school ever fills in.
// Missing class/curriculum, a bootcamp/competition offering with no dates set, or a curriculum
// with no published Academic Year, all degrade to [] (unrestricted — see isDateSchedulable)
// rather than blocking scheduling outright — dates are opt-in constraints, not a prerequisite
// for having a timetable.
// The run is checked before anything about the curriculum (4 Dec 2026): a bootcamp / competition
// class is capped to its run's dates even if its curriculum is missing.
async function getPeriodsForClass(classId) {
  const cls = await ClassModel.findById(classId);
  if (!cls) return [];
  const curriculum = cls.curriculumId ? await CurriculumModel.findById(cls.curriculumId) : null;
  const window = await programmeWindow(classId);
  if (window) {
    return [{ name: curriculum?.name || "Run", startDate: window.from, endDate: window.to, breakStartDate: "", breakEndDate: "" }];
  }
  if (!curriculum) return [];
  // A Home Learning child's class (their own class in the Home Learning hub) isn't held to school
  // terms (4 Dec 2026): the family learns all year, for as long as they stay, and a course simply
  // ends when its sessions run out. Terms made every lesson after the year's last term impossible.
  const hub = cls.schoolId ? await LearningHubModel.findById(cls.schoolId) : null;
  if (hub?.isHomeLearning) return [];
  const publishedVersion = await AcademicYearVersionModel.findPublished(curriculum.id);
  // Read every date the same way; a term whose dates can't be read counts as no term (nothing is
  // placed in it) rather than as no limit.
  return (publishedVersion?.periods || []).map((p) => ({
    ...p,
    startDate: dayOf(p.startDate) || "", endDate: dayOf(p.endDate) || "",
    breakStartDate: dayOf(p.breakStartDate) || "", breakEndDate: dayOf(p.breakEndDate) || "",
  }));
}

// The whole span a class's lessons can happen in: first term's start to last term's end (a run is
// one term). null = no dates set, so no limit. Breaks are ignored: this bounds a moved session (a
// one-off make-up day), which may fall on a day the weekly pattern wouldn't use.
function runSpan(periods) {
  const dated = periods.filter((p) => p.startDate && p.endDate);
  if (!periods.length) return null;
  if (!dated.length) return { from: "9999-12-31", to: "0000-01-01" };
  return {
    from: dated.map((p) => p.startDate).sort()[0],
    to: dated.map((p) => p.endDate).sort().pop(),
  };
}
function insideSpan(date, span) {
  return !span || (date >= span.from && date <= span.to);
}

// A date only counts as in-session if it falls inside some period's [startDate, endDate] and
// outside that period's own break window. Curricula that haven't configured periods yet (still
// common — this is opt-in, not required) impose no restriction at all, preserving the engine's
// original unrestricted behavior. A date not covered by ANY period — before/after the
// curriculum's span, or an unconfigured gap between two periods — is treated as not schedulable,
// same as an explicit break.
function isDateSchedulable(date, periods) {
  if (!periods.length) return true;
  const ms = toUtcMs(date);
  return periods.some((p) => {
    if (!p.startDate || !p.endDate) return false;
    if (ms < toUtcMs(p.startDate) || ms > toUtcMs(p.endDate)) return false;
    if (p.breakStartDate && p.breakEndDate && ms >= toUtcMs(p.breakStartDate) && ms <= toUtcMs(p.breakEndDate)) {
      return false;
    }
    return true;
  });
}

// Walks a single (classId, courseId) pair's Sessions onto the calendar: starting at its
// start-date anchor, every date whose weekday matches one of that course's configured slot
// weekdays AND falls within the curriculum's term calendar (not a break, not outside any period)
// consumes the next Session in order. A non-schedulable date is skipped outright — the cursor
// doesn't advance — so the Session that would have landed there simply lands on the next valid
// occurrence instead: scheduling pauses through a break and resumes right after. Nothing is
// persisted — this is recomputed from the anchor + current slots + current Sessions + current
// curriculum periods on every call, so editing any of those inputs is reflected immediately with
// no sync/migration code.
//
// skipsByDate ("YYYY-MM-DD" -> skip row) layers a teacher's one-off "we didn't hold this one" on
// top of the same mechanism: a "shift" skip behaves exactly like a break on that single date —
// continue without consuming, so the session that would have landed there cascades onto the next
// valid occurrence, same as scheduling already pauses through a break. A "merge" skip instead
// consumes the session but stashes it in pendingMerge rather than emitting it, so the very next
// valid occurrence emits it alongside whatever would normally land there (both get merged:true) —
// everything after that stays on its normal computed date, since only ONE date absorbed the
// extra session. pendingMerge is an array (not a flag) so consecutive skips of mixed mode compose
// correctly with no special-casing; the loop condition includes `|| pendingMerge.length` so a
// merge stashed on the course's very last session still gets a chance to flush instead of the
// walk terminating (cursor === sessions.length) before ever placing it.
async function resolveCoursePlacements({ classId, courseId, slotsByDay, startDate, from, to, periods, skipsByDate = {}, roomNameById = new Map() }) {
  const sessions = await SessionModel.findByCourseId(courseId);
  if (sessions.length === 0) return [];
  // Each event also carries the session's number within its module (19 Nov 2026) — sessionOrder
  // stays the course-wide order, for sorting.
  const numbering = await sessionNumbering(courseId);
  const events = [];
  let cursor = 0;
  let pendingMerge = [];
  const walkStart = toUtcMs(startDate) > toUtcMs(from) ? startDate : from;

  // A "move" skip relocates a session to an explicit target date the teacher picked — unlike
  // shift/merge (which only ever change what happens AT the origin date, still within the
  // course's normal weekday pattern), the target may not match any configured slot day at all
  // (a Monday class moved to a one-off Saturday makeup, say). Checked ahead of the weekday/
  // schedulability gates below rather than folded into the normal per-day logic, since the whole
  // point of a manual override is that it works even on a day that wouldn't normally qualify.
  // Keyed by newDate (not the origin date skipsByDate itself uses) since that's when it actually
  // needs to be looked up during the walk.
  const moveTargetsByDate = {};
  Object.values(skipsByDate).forEach((skip) => {
    if (skip.mode === "move" && skip.newDate) moveTargetsByDate[skip.newDate] = skip;
  });
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  // A moved session's target date can fall AFTER the cursor has already consumed every other
  // session (e.g. the course's whole run already finished, but this one got pushed out to a
  // one-off makeup weeks later) — without this, the walk's own stop condition (nothing left to
  // consume) would end the loop before ever reaching that date, and the moved session would
  // simply vanish instead of relocating. Same "give the last one a chance to flush" reasoning
  // pendingMerge.length already gets in this same condition, just for a date instead of a flag.
  const latestMoveTargetMs = Object.keys(moveTargetsByDate).reduce((max, d) => Math.max(max, toUtcMs(d)), 0);
  // A moved session stays inside the class's run too (4 Dec 2026): one moved past a bootcamp's
  // last day is not shown (the move form refuses such a date now; this covers older moves and a
  // run whose dates were brought in later).
  const span = runSpan(periods);

  // The cursor must still advance through every occurrence from the anchor date onward, even
  // ones before `from`, so a session's position on the calendar doesn't depend on which range
  // happens to be requested — only walk from `from` when it's already past the anchor.
  const walkEnd = span && span.to < to ? span.to : to;
  for (let ms = toUtcMs(startDate); ms <= toUtcMs(walkEnd) && (cursor < sessions.length || pendingMerge.length || ms <= latestMoveTargetMs); ms += ONE_DAY_MS) {
    const date = fromUtcMs(ms);
    const day = weekdayOf(date);

    const moveTarget = moveTargetsByDate[date];
    if (moveTarget && toUtcMs(date) >= toUtcMs(walkStart) && insideSpan(date, span)) {
      const movedSession = sessionById.get(moveTarget.sessionId);
      if (movedSession) {
        events.push({
          date, dayOfWeek: day, classId, courseId,
          sessionId: movedSession.id, sessionTitle: movedSession.title, sessionOrder: movedSession.order, ...placeFields(numbering, movedSession.id),
          teacherId: moveTarget.teacherId || null, startTime: moveTarget.startTime, endTime: moveTarget.endTime,
          room: roomNameById.get(moveTarget.roomId) || "",
          merged: false, moved: true,
        });
      }
    }

    // The version of the lesson in force on this date: a change keeps past sessions where they were.
    const slot = slotForDate(slotsByDay[day], date);
    if (!slot) continue;
    if (!isDateSchedulable(date, periods)) continue;

    const skip = skipsByDate[date];
    // Consumed here (the session it points at is emitted above, on its target date instead) —
    // never falls through to the normal emit below, unlike shift (which just pauses the cursor)
    // or merge (which stashes for the next occurrence to absorb).
    if (skip && skip.mode === "move" && cursor < sessions.length) { cursor += 1; continue; }
    if (skip && skip.mode === "shift" && cursor < sessions.length) continue;
    if (skip && skip.mode === "merge" && cursor < sessions.length) {
      pendingMerge.push(sessions[cursor]);
      cursor += 1;
      continue;
    }

    const toEmit = cursor < sessions.length ? [...pendingMerge, sessions[cursor]] : [...pendingMerge];
    if (cursor < sessions.length) cursor += 1;
    pendingMerge = [];
    if (toEmit.length === 0) continue;
    if (toUtcMs(date) < toUtcMs(walkStart)) continue;

    for (const session of toEmit) {
      events.push({
        date, dayOfWeek: day, classId, courseId,
        sessionId: session.id, sessionTitle: session.title, sessionOrder: session.order, ...placeFields(numbering, session.id),
        teacherId: slot.teacherId || null, startTime: slot.startTime, endTime: slot.endTime, room: roomNameById.get(slot.roomId) || "",
        merged: toEmit.length > 1,
      });
    }
  }
  return events;
}

// Break windows (from periods that have one set) overlapping [from, to] — surfaced separately
// from events so the calendar UI can shade/label them even on days with no session at all.
// classIds tags which class this break actually belongs to — a break is a property of a whole
// curriculum/program (every class within it shares the exact same dates), but a merged teacher/
// learner calendar (see resolveTeacherCalendar/resolveLearnerCalendar) can span several different
// curricula at once, each with its own independent calendar. Without this tag the UI has no way
// to tell "every class is on break today" apart from "only some of the classes I'm looking at
// are" — see dedupeBreaks below for how these get merged across classes.
function breaksInRange(periods, from, to, classId) {
  const fromMs = toUtcMs(from);
  const toMs = toUtcMs(to);
  return periods
    .filter((p) => p.breakStartDate && p.breakEndDate)
    .filter((p) => toUtcMs(p.breakStartDate) <= toMs && toUtcMs(p.breakEndDate) >= fromMs)
    .map((p) => ({ start: p.breakStartDate, end: p.breakEndDate, label: p.name ? `${p.name} Break` : "Break", classIds: [classId] }));
}

// Two classes on the same curriculum produce identical {start,end,label} breaks — those merge
// into one entry with both classIds, rather than the dedupe silently keeping only the last one
// seen and losing track of who else it applies to.
function dedupeBreaks(breaks) {
  const seen = new Map();
  for (const b of breaks) {
    const key = `${b.start}:${b.end}:${b.label}`;
    const existing = seen.get(key);
    if (existing) existing.classIds = [...new Set([...existing.classIds, ...b.classIds])];
    else seen.set(key, { ...b, classIds: [...b.classIds] });
  }
  return [...seen.values()];
}

// Groups one class's skip rows by courseId -> {date: skipRow}, mirroring resolveCalendar's own
// slotsByCourse grouping — one query per class (see SessionSkipModel.findByClassId), reused both
// by the per-course walk (needs the full, unscoped set for cursor correctness — same reasoning
// resolveCoursePlacements already applies to periods/anchors) and by skippedSessionsInRange below.
function groupSkipsByCourse(skipRows) {
  const byCourse = {};
  for (const s of skipRows) {
    byCourse[s.courseId] = byCourse[s.courseId] || {};
    byCourse[s.courseId][s.date] = s;
  }
  return byCourse;
}

// Skip rows within [from, to] — surfaced separately from events for the same reason breaks are
// (see breaksInRange above): so the UI can mark a date that would otherwise look like the class
// silently vanished with no explanation. Unlike the unscoped skipsByDate map fed into the
// resolver's own walk, this is deliberately range-filtered, same relationship breaksInRange has
// to periods.
function skippedSessionsInRange(skipRows, from, to) {
  const fromMs = toUtcMs(from);
  const toMs = toUtcMs(to);
  return skipRows
    .filter((s) => { const ms = toUtcMs(s.date); return ms >= fromMs && ms <= toMs; })
    .map((s) => ({ id: s.id, classId: s.classId, courseId: s.courseId, date: s.date, sessionId: s.sessionId, mode: s.mode, reason: s.reason || "" }));
}

// An online / hybrid hub's class rides its joining link on each of its events, so every calendar
// built from them — educator, learner, parent, hub — can offer "Join": the class's own link
// (classes.meetingLink) if it has one, else the hub's (learning_hubs.meetingLink). Only people
// already scoped to that class's calendar ever receive it; the public site never does.
function onlineLinkFor(cls, hub) {
  if (!hub || !["virtual", "hybrid"].includes(hub.deliveryMode)) return null;
  return cls.meetingLink || hub.meetingLink || null;
}

const TimetableService = {
  async listForClass(classId) {
    return TimetableModel.findAll({ classId });
  },

  async listCourseSchedules(classId) {
    return CourseScheduleModel.findByClassId(classId);
  },

  // One class's start date for one course (19 Nov 2026: checked here, not only hinted in the UI).
  //   - the course needs a weekly slot in this class first (nothing to anchor otherwise);
  //   - the date must fall inside the class's run: its bootcamp/competition dates, or its published
  //     Academic Year terms (a date in a break is fine - Session 1 moves to after it). A class with
  //     no dates configured anywhere is unrestricted, as the calendar engine is;
  //   - moving a start date that sessions were already taught or registered against moves every
  //     session's date, while those records stay on the old dates - so that needs `confirmMove`.
  // Errors carry a `code` the page acts on (OUTSIDE_RUN, NO_SLOT, HAS_HELD_SESSIONS).
  // The class's dated run as the calendar engine sees it (bootcamp/competition dates, else its
  // published Academic Year terms with their breaks) — for the Timetable page's start-date checks,
  // which a hub login can't read from the admin-only Academic Year routes (19 Nov 2026).
  getPeriodsForClass(classId) {
    return getPeriodsForClass(classId);
  },

  async setCourseSchedule(classId, courseId, startDate, { confirmMove = false } = {}) {
    const fail = (message, code, extra = {}) => { throw Object.assign(new Error(message), { statusCode: 409, code, ...extra }); };
    const slots = await TimetableModel.findAll({ classId });
    if (!slots.some((s) => s.courseId === courseId)) {
      fail("Add a weekly slot for this course in this class first - the start date anchors its Session 1 to one of those slots.", "NO_SLOT");
    }
    const periods = await getPeriodsForClass(classId);
    if (periods.length) {
      const ms = toUtcMs(startDate);
      const inside = periods.some((p) => p.startDate && p.endDate && ms >= toUtcMs(p.startDate) && ms <= toUtcMs(p.endDate));
      if (!inside) {
        const dated = periods.filter((p) => p.startDate && p.endDate);
        const span = dated.length ? `${dated[0].startDate} to ${dated[dated.length - 1].endDate}` : "";
        const hint = await require("../classes/class-former-members").outsideRunHint(classId);
        fail(`That date is outside this class's run${span ? ` (${span})` : ""} - pick a date inside it.${hint}`, "OUTSIDE_RUN", { periods: dated.map((p) => ({ name: p.name, startDate: p.startDate, endDate: p.endDate })) });
      }
    }
    const existing = await CourseScheduleModel.findOne(classId, courseId);
    if (existing && existing.startDate !== startDate && !confirmMove) {
      const held = await SessionOccurrenceModel.findByClassAndCourse(classId, courseId);
      const heldCount = held.filter((o) => o.taughtAt || o.attendanceLockedAt || o.status === "taught").length;
      if (heldCount > 0) {
        fail(`${heldCount} session${heldCount === 1 ? " has" : "s have"} already been taught or registered for this course in this class. Moving the start date moves every session to new dates, but those records stay on the old ones.`, "HAS_HELD_SESSIONS", { heldCount });
      }
    }
    return CourseScheduleModel.setSchedule(classId, courseId, startDate);
  },

  // The read-time scheduling engine: every configured course for this class, walked onto real
  // dates between `from` and `to`. Courses with slots but no start-date anchor yet are silently
  // excluded — the UI is responsible for prompting the school to set one. Also returns this
  // class's curriculum break windows overlapping the range, so the UI can explain empty days.
  async resolveCalendar({ classId, from, to }) {
    // Each course's lessons per weekday, as they are now and as they were (timetable-version.model.js).
    const slots = [...(await TimetableModel.findAll({ classId })), ...(await TimetableVersionModel.findByClassId(classId))];
    const slotsByCourse = {};
    for (const slot of slots) {
      if (!DAYS_OF_WEEK.includes(slot.dayOfWeek)) continue;
      slotsByCourse[slot.courseId] = slotsByCourse[slot.courseId] || {};
      (slotsByCourse[slot.courseId][slot.dayOfWeek] = slotsByCourse[slot.courseId][slot.dayOfWeek] || []).push(slot);
    }

    const periods = await getPeriodsForClass(classId);
    const anchors = await CourseScheduleModel.findByClassId(classId);
    const skipRows = await SessionSkipModel.findByClassId(classId);
    const skipsByCourse = groupSkipsByCourse(skipRows);
    // Resolved server-side so the emitted event shape (room: <string>) stays exactly what
    // CalendarView.jsx already renders — the client never needs to know about roomId at all.
    const roomIds = [...new Set(slots.map((s) => s.roomId).filter(Boolean))];
    const rooms = roomIds.length ? await RoomModel.findAll({ ids: roomIds }) : [];
    const roomNameById = new Map(rooms.map((r) => [r.id, r.name]));
    const eventLists = await Promise.all(anchors.map((anchor) => {
      const slotsByDay = slotsByCourse[anchor.courseId];
      if (!slotsByDay) return [];
      return resolveCoursePlacements({
        classId, courseId: anchor.courseId, slotsByDay, startDate: anchor.startDate, from, to, periods,
        skipsByDate: skipsByCourse[anchor.courseId] || {}, roomNameById,
      });
    }));
    const cls = await ClassModel.findById(classId);
    const hub = cls && (await LearningHubModel.findById(cls.schoolId));
    const meetingLink = cls ? onlineLinkFor(cls, hub) : null;
    // Every event says what it is and where, so no calendar has to look names up for itself (a
    // class can run a different curriculum from its hub's).
    const placed = eventLists.flat();
    const courseIds = [...new Set(placed.map((e) => e.courseId))];
    const courseNames = new Map(courseIds.length ? (await db("courses").whereIn("id", courseIds).select("id", "name")).map((c) => [c.id, c.name]) : []);
    const className = cls ? `${cls.gradeName}${cls.streamName ? ` · ${cls.streamName}` : ""}` : "";
    // Sessions someone else has been asked to cover, or is covering (modules/session-covers/).
    const covers = await require("../session-covers/session-cover.service").labelsForClass(classId, from, to).catch(() => new Map());
    const events = placed.map((e) => {
      const cover = covers.get(`${e.sessionId}|${e.date}`);
      return {
        ...e, courseName: courseNames.get(e.courseId) || null, className, hubId: hub?.id || null, hubName: hub?.name || null,
        online: hub?.deliveryMode === "virtual", ...(meetingLink ? { meetingLink } : {}), ...(cover ? { cover } : {}),
      };
    });
    return {
      events: events.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
      breaks: breaksInRange(periods, from, to, classId),
      skippedSessions: skippedSessionsInRange(skipRows, from, to),
    };
  },

  // Same class-resolution as listForTeacher, but returning calendar events instead of slots.
  // Classes can sit on different curricula (different term calendars), so breaks are merged
  // across every linked class rather than assumed to be one shared calendar.
  async resolveTeacherCalendar(teacherId, from, to) {
    const links = await ClassCourseTeacherLinkModel.findByTeacherId(teacherId);
    const pairKey = (classId, courseId) => `${classId}:${courseId}`;
    const linkedPairs = new Set(links.map((l) => pairKey(l.classId, l.courseId)));
    const classIds = [...new Set(links.map((l) => l.classId))];
    const results = await Promise.all(classIds.map((classId) => TimetableService.resolveCalendar({ classId, from, to })));
    const events = results
      .flatMap((r) => r.events)
      .filter((e) => linkedPairs.has(pairKey(e.classId, e.courseId)))
      .filter((e) => !e.teacherId || e.teacherId === teacherId);
    // Sessions of other classes they've agreed to cover (modules/session-covers/).
    const covering = await require("../session-covers/session-cover.service").coveringEvents(teacherId, from, to).catch(() => []);
    return { events: [...events, ...covering], breaks: dedupeBreaks(results.flatMap((r) => r.breaks)), skippedSessions: results.flatMap((r) => r.skippedSessions) };
  },

  // Same class-resolution as listForLearner, but returning calendar events instead of slots.
  async resolveLearnerCalendar(learnerId, from, to) {
    const links = await LearnerHubLinkModel.findByLearnerId(learnerId);
    const classIds = links.filter((l) => l.classId && l.status === "active").map((l) => l.classId);
    const results = await Promise.all(classIds.map((classId) => TimetableService.resolveCalendar({ classId, from, to })));
    return { events: results.flatMap((r) => r.events), breaks: dedupeBreaks(results.flatMap((r) => r.breaks)), skippedSessions: results.flatMap((r) => r.skippedSessions) };
  },

  // Same merge pattern as resolveTeacherCalendar/resolveLearnerCalendar above, scoped to every
  // class at one Learning Hub instead of one person's linked classes — the school-portal's
  // "All Classes" view.
  async resolveHubCalendar(hubId, from, to) {
    const classes = await ClassModel.findAll({ schoolId: hubId });
    const classIds = classes.map((c) => c.id);
    const results = await Promise.all(classIds.map((classId) => TimetableService.resolveCalendar({ classId, from, to })));
    return { events: results.flatMap((r) => r.events), breaks: dedupeBreaks(results.flatMap((r) => r.breaks)), skippedSessions: results.flatMap((r) => r.skippedSessions) };
  },

  // Every slot belonging to a (classId, courseId) pair this teacher is actually linked to (see
  // class-course-teacher-link.model.js) — a slot with no teacherId override is implied to be
  // taught by whichever educator(s) are linked to that course in that class, not just the
  // primary, so every co-teacher sees it on their own timetable too.
  async listForTeacher(teacherId) {
    const links = await ClassCourseTeacherLinkModel.findByTeacherId(teacherId);
    const pairKey = (classId, courseId) => `${classId}:${courseId}`;
    const linkedPairs = new Set(links.map((l) => pairKey(l.classId, l.courseId)));
    const classIds = [...new Set(links.map((l) => l.classId))];
    const slots = await TimetableModel.findByClassIds(classIds);
    return slots
      .filter((s) => linkedPairs.has(pairKey(s.classId, s.courseId)))
      .filter((s) => !s.teacherId || s.teacherId === teacherId);
  },

  // Every slot for every class this learner is currently actively enrolled in — a learner can
  // be enrolled at more than one hub/class at once (see learner-hub-link.model.js).
  async listForLearner(learnerId) {
    const links = await LearnerHubLinkModel.findByLearnerId(learnerId);
    const classIds = links.filter((l) => l.classId && l.status === "active").map((l) => l.classId);
    return TimetableModel.findByClassIds(classIds);
  },

  // A new lesson on a course already running starts from a date (tomorrow unless told otherwise):
  // without one the calendar would place sessions on its weekday in the past and move all the rest.
  // An educator's availability never blocks a class: the timetable wins, and
  // mentor-booking.clashes.js deals with any session it lands on.
  async createSlot(data, { applyFrom = null } = {}) {
    assertTimes(data);
    await assertOneTimePerDay(data);
    const anchor = await CourseScheduleModel.findOne(data.classId, data.courseId);
    const started = !!anchor?.startDate && String(anchor.startDate).slice(0, 10) <= todayInKenya();
    const validFrom = started ? applyDate(applyFrom) : null;
    if (await hasConflict({ ...data, validFrom })) {
      conflictError("This time overlaps with an existing slot for this class, teacher, or room");
    }
    const created = await TimetableModel.create({ ...data, ...(validFrom ? { validFrom } : {}) });
    if (anchor) tellPeople({ before: null, after: created, from: validFrom });
    return created;
  },

  // Changing a lesson that has already run keeps the old version up to the day before `applyFrom`,
  // so past sessions stay where they happened. `correctPast` is for a time that was simply wrong.
  async updateSlot(id, data, { applyFrom = null, correctPast = false, changedBy = null } = {}) {
    const existing = await TimetableModel.findById(id);
    if (!existing) notFound("Timetable slot not found");
    const merged = { ...existing, ...data };
    assertTimes(merged);
    if (merged.dayOfWeek !== existing.dayOfWeek || merged.courseId !== existing.courseId) await assertOneTimePerDay(merged, id);
    const from = correctPast ? null : applyDate(applyFrom);
    if (await hasConflict({ ...merged, excludeId: id, validFrom: from })) {
      conflictError("This time overlaps with an existing slot for this class, teacher, or room");
    }
    const changed = ["dayOfWeek", "startTime", "endTime", "teacherId", "roomId"].some((k) => (merged[k] || null) !== (existing[k] || null));
    const moved = ["dayOfWeek", "startTime", "endTime"].some((k) => merged[k] !== existing[k]);
    const keepPast = !!(changed && from && (await ranBefore(existing, from)));
    let updated;
    if (keepPast) {
      await db.transaction(async (trx) => {
        await TimetableVersionModel.create(oldVersion(existing, addDaysTo(from, -1), changedBy), trx);
        await trx("timetable_slots").where({ id }).update({ ...data, validFrom: from, updatedAt: new Date() });
      });
      updated = await TimetableModel.findById(id);
    } else {
      updated = await TimetableModel.update(id, data);
    }
    if (moved) tellPeople({ before: existing, after: updated, from: keepPast ? from : null });
    return updated;
  },

  async deleteSlot(id, { applyFrom = null, correctPast = false, changedBy = null } = {}) {
    const existing = await TimetableModel.findById(id);
    if (!existing) notFound("Timetable slot not found");
    const from = correctPast ? null : applyDate(applyFrom);
    const keepPast = !!(from && (await ranBefore(existing, from)));
    if (keepPast) await TimetableVersionModel.create(oldVersion(existing, addDaysTo(from, -1), changedBy));
    await TimetableModel.delete(id);
    tellPeople({ before: existing, after: null, from: keepPast ? from : null });
    return { message: "Timetable slot deleted" };
  },

  // Which of the given candidate teachers (the same ids already populating the school-portal's
  // teacher <select>) are already teaching another class at this day/time — the one thing that
  // stops a slot. Surfaced ahead of save time so the picker can flag it, same role getBusyRoomIds
  // plays for rooms (room.service.js). excludeSlotId lets editing a slot ignore its own booking.
  async getConflictingTeacherIds(teacherIds, { classId, dayOfWeek, startTime, endTime, excludeSlotId }) {
    if (!teacherIds?.length || !dayOfWeek || !startTime || !endTime) return [];
    const daySlots = await TimetableModel.findAll({ dayOfWeek });
    const overlapping = daySlots.filter((s) => s.id !== excludeSlotId && s.classId !== classId && timesOverlap(startTime, endTime, s.startTime, s.endTime));
    const overlappingTeacherIdSets = await Promise.all(overlapping.map((s) => resolveEffectiveTeacherIds(s.classId, s.courseId, s.teacherId)));
    return teacherIds.filter((teacherId) => overlappingTeacherIdSets.some((ids) => ids.includes(teacherId)));
  },

  // Of these educators, who'd be teaching outside the hours they've said they prefer — a soft
  // warning for whoever sets the timetable. It never stops the slot being saved.
  async getOutsideHoursTeacherIds(teacherIds, { dayOfWeek, startTime, endTime }) {
    if (!teacherIds?.length || !dayOfWeek || !startTime || !endTime) return [];
    const rows = await TeacherAvailabilityModel.findByTeacherIds(teacherIds);
    return teacherIds.filter((id) => !insideStatedHours(rows.filter((r) => r.teacherId === id), { dayOfWeek, startTime, endTime }));
  },

  // A teacher's "we didn't hold this one" record — see resolveCoursePlacements for how mode
  // plugs into the calendar walk. Pre-checked (not caught as a DB duplicate-key error), same
  // "app-level pre-check" convention every other uniqueness guard in this codebase already uses
  // (e.g. class.service.js's assertStreamAvailable). Merge structurally needs a following
  // occurrence to attach to, so it's rejected outright on a course's actual last session rather
  // than silently degrading to shift-like behavior at write time.
  async createSkip({ classId, courseId, date, sessionId, mode, reason, newDate, createdBy }) {
    const existing = await SessionSkipModel.findOne(classId, courseId, date);
    if (existing) conflictError("This session has already been rescheduled.");
    if (mode === "merge") {
      const courseSessions = await SessionModel.findByCourseId(courseId);
      const isLast = courseSessions[courseSessions.length - 1]?.id === sessionId;
      if (isLast) conflictError("This is the final session in the course. There's no next session to merge it with. Use \"Move all future sessions forward\" instead.");
    }
    // "move" snapshots the origin slot's own time/room/teacher onto the skip row rather than
    // re-deriving them at calendar-read time — the target date may not match any of the course's
    // configured weekday slots at all (a Monday class moved to a one-off Saturday makeup, say),
    // so there may be nothing to derive from once the origin date's own weekday no longer applies.
    let moveSnapshot = {};
    if (mode === "move") {
      const span = runSpan(await getPeriodsForClass(classId));
      if (newDate && !insideSpan(newDate, span)) {
        conflictError(`That date is outside this class's run (${span.from} to ${span.to}). Pick a date inside it.`);
      }
      const targetTaken = await SessionSkipModel.findByNewDate(classId, courseId, newDate);
      if (targetTaken) conflictError("Another session is already scheduled on that date.");
      const dayOfWeek = weekdayOf(date);
      const versions = await TimetableVersionModel.findByClassId(classId);
      const daySlots = [...(await TimetableModel.findAll({ classId, dayOfWeek })), ...versions.filter((v) => v.dayOfWeek === dayOfWeek)];
      const originSlot = slotForDate(daySlots.filter((s) => s.courseId === courseId), date);
      moveSnapshot = {
        newDate,
        startTime: originSlot?.startTime || null,
        endTime: originSlot?.endTime || null,
        roomId: originSlot?.roomId || null,
        teacherId: originSlot?.teacherId || null,
      };
    }
    return SessionSkipModel.create({ classId, courseId, date, sessionId, mode, reason: reason || "", createdBy: createdBy || null, ...moveSnapshot });
  },

  async deleteSkip(id) {
    const deleted = await SessionSkipModel.delete(id);
    if (!deleted) notFound("Reschedule record not found");
    return { message: "Reschedule undone" };
  },

  async listSkips(classId) {
    return SessionSkipModel.findByClassId(classId);
  },

  // "What happened in this session" — the click-through detail behind a single calendar event.
  // classId+date (not just sessionId) are required because the same session can land on
  // different real dates in different classes running the same course; attendance in particular
  // is keyed by exactly that pair (see attendance.model.js). Resolved fresh from Attendance +
  // Reports on every call, same "nothing persisted, nothing cached" posture as the rest of this
  // engine — a session viewed again after attendance is marked or grading finishes just reflects
  // the current state, no invalidation needed.
  async getSessionSummary({ classId, sessionId, date }) {
    const session = await SessionModel.findById(sessionId);
    if (!session) notFound("Session not found");
    const cls = await ClassModel.findById(classId);
    if (!cls) notFound("Class not found");
    const course = await CourseModel.findById(session.courseId);
    const courseSessions = await SessionModel.findByCourseId(session.courseId);
    const totalSessions = courseSessions.length;
    const numbering = await sessionNumbering(session.courseId);

    // Same teacher-resolution order as TimetablePage.jsx's resolveTeacherLabel: an explicit
    // override on that day's slot wins, otherwise whichever educator is primary for this course
    // in this class.
    const dayOfWeek = weekdayOf(date);
    const classSlots = [...(await TimetableModel.findAll({ classId })), ...(await TimetableVersionModel.findByClassId(classId))];
    const slot = classSlots.find((s) => s.courseId === session.courseId && s.dayOfWeek === dayOfWeek && validOn(s, date));
    const allCourseLinks = await ClassCourseTeacherLinkModel.findByClassId(classId);
    const courseLinks = allCourseLinks.filter((l) => l.courseId === session.courseId);
    const primaryLink = courseLinks.find((l) => l.isPrimary) || courseLinks[0] || null;
    const teacherId = slot?.teacherId || primaryLink?.teacherId || null;
    const teacher = teacherId ? await TeacherModel.findById(teacherId) : null;

    // Attendance is recorded per classId+date, not per course/session — a class only ever runs
    // one session on a given date in practice, so this date's attendance IS this session's
    // attendance (see attendance.model.js's own key).
    const allLinks = await LearnerHubLinkModel.findByClassId(classId);
    const enrolledLinks = allLinks.filter((l) => l.status === "active");
    const learners = await LearnerModel.findAll({ ids: enrolledLinks.map((l) => l.learnerId) });
    const learnersById = new Map(learners.map((l) => [l.id, l]));
    const attendanceRecords = await AttendanceModel.findByClassAndDate(classId, date);
    const counts = { present: 0, absent: 0, late: 0, excused: 0 };
    const records = attendanceRecords.map((a) => {
      if (counts[a.status] !== undefined) counts[a.status] += 1;
      return { learnerId: a.learnerId, learner: learnersById.get(a.learnerId) || null, status: a.status, notes: a.notes || "" };
    });

    // The durable occurrence record for this exact (class, session, date), so the summary view
    // can show/offer the "mark taught" / "close attendance" close-out actions. Only materialised
    // for a date that has already happened — a future session has nothing to close out yet.
    // Uses the class-wide sync (not a bare create) so this one call also keeps every other past
    // occurrence and the auto-lock sweep current, same lazy-on-read posture as the reports side.
    let occurrence = null;
    if (date <= new Date().toISOString().slice(0, 10)) {
      await SessionOccurrenceService.syncClassOccurrences(classId, (args) => TimetableService.resolveCalendar(args));
      occurrence = await SessionOccurrenceModel.findOne(classId, sessionId, date);
    }

    return {
      // number / count: within its module (19 Nov 2026); order / totalSessions: the whole course.
      session: { id: session.id, title: session.title, order: session.order, totalSessions, ...(() => { const p = placeFields(numbering, session.id); return { number: p.sessionNumber, count: p.sessionCount, moduleName: p.moduleName }; })() },
      course: course ? { id: course.id, name: course.name } : null,
      class: { id: cls.id, gradeName: cls.gradeName, streamName: cls.streamName || "" },
      date,
      teacher: teacher ? { id: teacher.id, name: `${teacher.firstName} ${teacher.lastName}` } : null,
      occurrence: occurrence
        ? {
            id: occurrence.id,
            status: occurrence.status,
            attendanceState: occurrence.attendanceState,
            taughtAt: occurrence.taughtAt,
            attendanceLockedAt: occurrence.attendanceLockedAt,
            note: occurrence.note || "",
          }
        : null,
      attendance: {
        marked: attendanceRecords.length > 0,
        enrolledCount: enrolledLinks.length,
        counts,
        records,
      },
      grading: await ReportService.getSessionSummaryForClass(classId, sessionId),
    };
  },

  // Lightweight sibling of getSessionSummary, for the calendar's at-a-glance status badges — one
  // call for every visible event's (classId, sessionId, date) triple instead of a full-detail
  // fetch (with learner rosters) per card. Same underlying numbers as getSessionSummary's
  // attendance/grading blocks, just counts instead of per-learner rows, and silently skips a
  // triple whose session no longer exists rather than erroring out the whole batch over one
  // stale card.
  async getSessionStatusBulk(occurrences) {
    const result = {};
    for (const { classId, sessionId, date } of occurrences) {
      const session = await SessionModel.findById(sessionId);
      if (!session) continue;
      const links = await LearnerHubLinkModel.findByClassId(classId);
      const enrolledCount = links.filter((l) => l.status === "active").length;
      const attendanceRecords = await AttendanceModel.findByClassAndDate(classId, date);
      const presentCount = attendanceRecords.filter((a) => a.status === "present").length;
      const grading = await ReportService.getSessionSummaryForClass(classId, sessionId);
      result[`${classId}-${sessionId}-${date}`] = {
        attendanceMarked: attendanceRecords.length > 0,
        attendancePercent: enrolledCount > 0 ? Math.round((presentCount / enrolledCount) * 100) : null,
        gradingRequired: grading.requiredCount > 0,
        gradingComplete: grading.requiredCount > 0 && grading.fullyGradedCount === grading.totalLearners,
        gradingPercent: grading.totalLearners > 0 ? Math.round((grading.fullyGradedCount / grading.totalLearners) * 100) : null,
      };
    }
    return result;
  },
};

// Exported alongside the service object (not just used internally by hasConflict above) so
// room.service.js's getBusyRoomIds can reuse the exact same overlap rule instead of duplicating it.
module.exports = TimetableService;
module.exports.timesOverlap = timesOverlap;
module.exports.hasConflict = hasConflict;
module.exports.isDateSchedulable = isDateSchedulable;
module.exports.findClashes = findClashes;
module.exports.applyDate = applyDate;
module.exports.ranBefore = ranBefore;
module.exports.dayOf = dayOf;
module.exports.runSpan = runSpan;
module.exports.insideSpan = insideSpan;
