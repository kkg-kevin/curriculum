const db = require("../../config/db");
const NotificationService = require("../notifications/notification.service");

// In-app notifications (and, for the types in notification.emails.js's EMAIL_TYPES, emails) for
// parent–mentor check-ins. Each goes to one person (notifyPerson — never fanned out to an
// organisation's admins) with a dedupeKey, so a job or page that runs again sends nothing twice.
// None of these may fail what triggered them — they're logged and dropped.
//
// Parents open theirs in /parent/mentor-checkins, educators in /teacher-portal/mentor-checkins.

const PARENT_BASE = "/parent/mentor-checkins";
const EDUCATOR_BASE = "/teacher-portal/mentor-checkins";

const day = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const when = (m) => `${day(m.date)}, ${m.startTime}`;
const names = (list) => {
  const items = list.filter(Boolean);
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
};
const where = (round) => (round.format === "online" ? "online" : round.location ? `at ${round.location}` : "in person");

// How a family hears who they're meeting (12 Nov 2026): "John's Tech Educator, Jane Wanjiru," —
// the child first, then the educator's role and name (several: "Tech Educators, Jane and Ken,").
// Used mid-sentence, so it ends with a comma when there are names.
const childs = (childNames) => { const n = names(childNames || []); return n ? `${n}'s` : "Your child's"; };
function educatorPhrase(childNames, educatorNames = []) {
  const list = (educatorNames || []).filter(Boolean);
  const role = list.length > 1 ? "Tech Educators" : "Tech Educator";
  return list.length ? `${childs(childNames)} ${role}, ${names(list)},` : `${childs(childNames)} ${role}`;
}
// The round's educators by name, when the caller didn't pass them.
async function educatorNamesOf(round) {
  const ids = round?.educatorIds || [];
  if (!ids.length) return [];
  const rows = await db("teachers").whereIn("id", ids).select("id", "firstName", "lastName");
  const byId = new Map(rows.map((t) => [t.id, [t.firstName, t.lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim()]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

async function send(userId, event, ownerAdminId) {
  if (!userId) return;
  await NotificationService.notifyPerson(userId, { ...event, ownerAdminId, dedupeKey: `${event.dedupeKey}:${userId}` }).catch((err) => {
    console.error("[mentor-checkins] could not send a notification:", err.message);
  });
}
const sendAll = (userIds, event, ownerAdminId) => Promise.all([...new Set(userIds.filter(Boolean))].map((id) => send(id, event, ownerAdminId)));

const MentorCheckinNotifications = {
  // A round is set up: each family hears their time (3 days' notice at least) …
  scheduled(round, meeting, { childNames, educatorNames }) {
    return send(meeting.parentUserId, {
      type: "mentor_checkin_scheduled",
      title: `Check-in with ${childs(childNames)} Tech Educator${(educatorNames || []).length > 1 ? "s" : ""}`,
      message: `${educatorPhrase(childNames, educatorNames)} would like to meet you ${where(round)} on ${when(meeting)} to talk about how ${names(childNames) || "your child"} is doing. Confirm the time, or pick another that suits you.`,
      payload: { route: `${PARENT_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_scheduled:${meeting.id}`,
    }, round.ownerAdminId);
  },

  // … and the educators get the whole schedule.
  roundScheduled(round, educatorUserIds, { className, count }) {
    return sendAll(educatorUserIds, {
      type: "mentor_checkin_round_scheduled",
      title: `Parent check-ins for ${className}`,
      message: `${count} parent check-in${count === 1 ? "" : "s"} for ${className}, ${where(round)}, between ${day(round.windowStart)} and ${day(round.windowEnd)}. Each family's time is on your schedule.`,
      payload: { route: `${EDUCATOR_BASE}?round=${round.id}`, roundId: round.id },
      dedupeKey: `mentor_checkin_round_scheduled:${round.id}`,
    }, round.ownerAdminId);
  },

  // A check-in's time moved — by the parent (the educators are told) or by our team (the parent and
  // the educators are told).
  async changed(round, meeting, { byParent, parentName, childNames, educatorUserIds }) {
    const stamp = `${meeting.date} ${meeting.startTime}`;
    const educators = byParent ? [] : await educatorNamesOf(round);
    const toEducators = sendAll(educatorUserIds, {
      type: "mentor_checkin_changed",
      title: byParent ? `${parentName || "A parent"} picked another time` : "A parent check-in has moved",
      message: `The check-in with ${parentName || "a parent"} about ${names(childNames) || "their child"} is now on ${when(meeting)}.`,
      payload: { route: `${EDUCATOR_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_changed:${meeting.id}:${stamp}`,
    }, round.ownerAdminId);
    const toParent = byParent ? null : send(meeting.parentUserId, {
      type: "mentor_checkin_changed",
      title: "Your check-in has a new time",
      message: `Your check-in with ${educatorPhrase(childNames, educators)} about ${names(childNames) || "your child"} is now on ${when(meeting)} (${where(round)}).`,
      payload: { route: `${PARENT_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_changed:${meeting.id}:${stamp}`,
    }, round.ownerAdminId);
    return Promise.all([toEducators, toParent]);
  },

  async cancelled(round, meeting, { childNames, educatorUserIds, notifyEducators = true }) {
    const event = (base, message) => ({
      type: "mentor_checkin_cancelled",
      title: "A check-in has been cancelled",
      message: message || `The check-in about ${names(childNames) || "a learner"} on ${when(meeting)} won't go ahead.`,
      payload: { route: `${base}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_cancelled:${meeting.id}`,
    });
    const forParent = `Your check-in with ${educatorPhrase(childNames, await educatorNamesOf(round))} on ${when(meeting)} won't go ahead.`;
    return Promise.all([
      send(meeting.parentUserId, event(PARENT_BASE, forParent), round.ownerAdminId),
      notifyEducators ? sendAll(educatorUserIds, event(EDUCATOR_BASE), round.ownerAdminId) : null,
    ]);
  },

  // A whole round called off — the educators hear once.
  roundCancelled(round, educatorUserIds, { className }) {
    return sendAll(educatorUserIds, {
      type: "mentor_checkin_cancelled",
      title: `Parent check-ins for ${className} cancelled`,
      message: `The parent check-ins still to come for ${className} won't go ahead. The families have been told.`,
      payload: { route: EDUCATOR_BASE, roundId: round.id },
      dedupeKey: `mentor_checkin_round_cancelled:${round.id}`,
    }, round.ownerAdminId);
  },

  // On the day: the parent, with the link to join an online one …
  async todayForParent(round, meeting, { childNames }) {
    const educators = await educatorNamesOf(round);
    const join = round.format === "online" && round.meetingLink ? ` Join here: ${round.meetingLink}` : "";
    return send(meeting.parentUserId, {
      type: "mentor_checkin_today",
      title: "Your check-in is today",
      message: `Your check-in with ${educatorPhrase(childNames, educators)} is today at ${meeting.startTime} (${where(round)}).${join}`,
      payload: { route: `${PARENT_BASE}/meetings/${meeting.id}`, meetingId: meeting.id, meetingLink: round.format === "online" ? round.meetingLink || null : null },
      dedupeKey: `mentor_checkin_today:${meeting.id}:${meeting.date}`,
    }, round.ownerAdminId);
  },

  // … and each educator once for all of theirs that day.
  todayForEducator(userId, date, meetings, ownerAdminId) {
    const first = [...meetings].sort((a, b) => a.startTime.localeCompare(b.startTime))[0];
    return send(userId, {
      type: "mentor_checkin_today",
      title: meetings.length === 1 ? "A parent check-in today" : `${meetings.length} parent check-ins today`,
      message: `${meetings.length === 1 ? "Your parent check-in today is" : "Your first parent check-in today is"} at ${first.startTime}. Write each report once it's done.`,
      payload: { route: EDUCATOR_BASE },
      dedupeKey: `mentor_checkin_today_educator:${date}`,
    }, ownerAdminId);
  },

  // The report is in — the parent reads it and approves it.
  reportReady(round, meeting, { childNames, educatorName }) {
    return send(meeting.parentUserId, {
      type: "mentor_checkin_report_ready",
      title: `Report from your check-in about ${names(childNames) || "your child"}`,
      message: `${educatorPhrase(childNames, educatorName ? [educatorName] : [])} has written up your check-in on ${day(meeting.date)}. Read it through, then approve it.`,
      payload: { route: `${PARENT_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_report_ready:${meeting.id}`,
    }, round.ownerAdminId);
  },

  // ---- Automatic check-ins (1 Dec 2026, mentor-checkin.automation.js) ----

  // A learner reached the rule's session and their family has a check-in — to the class's educators.
  autoMeeting(round, meeting, educatorUserIds, { parentName, childNames, className }) {
    return sendAll(educatorUserIds, {
      type: "mentor_checkin_auto_meeting",
      title: `Parent check-in with ${parentName || "a family"}`,
      message: `${names(childNames) || "A learner"} in ${className} reached the point in the course for a parent check-in. It's on ${when(meeting)}, ${where(round)}.`,
      payload: { route: `${EDUCATOR_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_auto_meeting:${meeting.id}`,
    }, round.ownerAdminId);
  },

  // A rule set a class's round up — to the workspace's admins (every one, NotificationService._notify).
  autoRoundSetUp(round, { className, courseName, sessionLabel, count }) {
    return NotificationService._notify(round.ownerAdminId, {
      type: "mentor_checkin_auto_set_up",
      title: `Parent check-ins set up for ${className}`,
      message: `${className} reaches ${sessionLabel} of ${courseName}, so ${count} parent check-in${count === 1 ? " was" : "s were"} set up automatically between ${day(round.windowStart)} and ${day(round.windowEnd)}. The families and educators have been told.`,
      payload: { route: `/mentor-checkins/rounds/${round.id}`, roundId: round.id },
      dedupeKey: `mentor_checkin_auto_set_up:${round.id}`,
      ownerAdminId: round.ownerAdminId,
    }).catch((err) => console.error("[mentor-checkins] could not send a notification:", err.message));
  },

  // A rule couldn't do its job for a class (or a learner) — to the admins, once per problem.
  autoProblem(ownerAdminId, targetId, { title, message }) {
    return NotificationService._notify(ownerAdminId, {
      type: "mentor_checkin_auto_problem",
      title,
      message,
      payload: { route: "/mentor-checkins?tab=auto" },
      dedupeKey: `mentor_checkin_auto_problem:${targetId}:${message.slice(0, 60)}`,
      ownerAdminId,
    }).catch((err) => console.error("[mentor-checkins] could not send a notification:", err.message));
  },

  // Reminders sent from the managers' to-do page (1 Dec 2026), once a day at most each.
  // The educators: the report of a check-in that has happened is still to write.
  reportReminder(round, meeting, educatorUserIds, { parentName, childNames, today }) {
    return sendAll(educatorUserIds, {
      type: "mentor_checkin_report_reminder",
      title: "A parent check-in still needs its report",
      message: `Please write up the check-in with ${parentName || "the parent"} about ${names(childNames) || "their child"} from ${day(meeting.date)}. The family is waiting to read it.`,
      payload: { route: `${EDUCATOR_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_report_reminder:${meeting.id}:${today}`,
    }, round.ownerAdminId);
  },

  // The parent: confirm the time, or read and approve the report.
  async parentReminder(round, meeting, { about, childNames, today }) {
    const educators = await educatorNamesOf(round);
    const confirming = about === "confirm";
    return send(meeting.parentUserId, {
      type: "mentor_checkin_parent_reminder",
      title: confirming ? "Please confirm your check-in time" : "Your check-in report is waiting for you",
      message: confirming
        ? `Your check-in with ${educatorPhrase(childNames, educators)} is on ${when(meeting)} (${where(round)}). Confirm the time, or pick another that suits you.`
        : `${educatorPhrase(childNames, educators)} wrote up your check-in on ${day(meeting.date)}. Read it through, then approve it.`,
      payload: { route: `${PARENT_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_parent_reminder:${meeting.id}:${about}:${today}`,
    }, round.ownerAdminId);
  },

  approved(round, meeting, { parentName, childNames, educatorUserIds }) {
    return sendAll(educatorUserIds, {
      type: "mentor_checkin_approved",
      title: `${parentName || "A parent"} approved the report`,
      message: `${parentName || "The parent"} has read and approved the report from the check-in about ${names(childNames) || "their child"} on ${day(meeting.date)}.${meeting.parentComment ? ` They added: "${String(meeting.parentComment).slice(0, 140)}"` : ""}`,
      payload: { route: `${EDUCATOR_BASE}/meetings/${meeting.id}`, meetingId: meeting.id },
      dedupeKey: `mentor_checkin_approved:${meeting.id}`,
    }, round.ownerAdminId);
  },
};

module.exports = MentorCheckinNotifications;
