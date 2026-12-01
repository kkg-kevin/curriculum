// The rules for check-ins — pure, no database, tested on their own (test/checkins.test.js).

// Where a check-in stands today: "reported" once its report is in; otherwise "due" from its day
// on (until the report is written — it stays due), "upcoming" before it.
function sessionState(session, today) {
  if (session.status === "reported") return "reported";
  return session.scheduledDate <= today ? "due" : "upcoming";
}

const REPORT_FIELDS = [
  ["highs", "Highs"],
  ["lows", "Lows"],
  ["resolutions", "Resolutions"],
];

// Whether a part says anything. The parts are rich text (HTML) — the editor's empty state is
// still markup ("<p></p>") — so tags don't count, but a picture on its own does. Reports from
// before 27 Oct 2026 are plain text, which this reads the same way.
function hasContent(value) {
  const html = String(value || "");
  if (/<img[\s>]/i.test(html)) return true;
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;
}

// What a report still needs: each of the three parts written ("None" is fine).
function reportProblems(report) {
  return REPORT_FIELDS
    .filter(([key]) => !hasContent(report?.[key]))
    .map(([, label]) => `Write the ${label.toLowerCase()} (write "None" if there were none)`);
}

// Where a task from the resolutions stands today: "done", or open — "overdue" past its deadline,
// "due" on it, "open" before it.
function taskState(task, today) {
  if (task.status === "done") return "done";
  if (task.dueDate < today) return "overdue";
  return task.dueDate === today ? "due" : "open";
}

// ---- The admin's work page (1 Dec 2026) ----

const dayDiff = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

// How the work page reads a check-in: an open one whose day has passed is overdue, on its day
// it's due today. (`sessionState` keeps "due" for both — the other portals use it.)
function workState(session, today) {
  const state = sessionState(session, today);
  if (state !== "due") return state;
  return session.scheduledDate < today ? "overdue" : "due_today";
}

// How many days late an unwritten report (or an open task) is; 0 when it isn't.
const sessionDaysLate = (session, today) => (session.status !== "reported" && session.scheduledDate < today ? dayDiff(session.scheduledDate, today) : 0);
const taskDaysLate = (task, today) => (task.status !== "done" && task.dueDate < today ? dayDiff(task.dueDate, today) : 0);

// Who a reminder about a check-in's report goes to, or why it can't be sent: its Account Manager
// and Training Lead (never the person reminding), from its day until the report is in.
function reportReminderTargets(session, today, byUserId) {
  if (session.status === "reported") return { userIds: [], reason: "The report is already in" };
  if (session.scheduledDate > today) return { userIds: [], reason: "The check-in hasn't happened yet" };
  const userIds = [...new Set([session.accountManagerId, session.trainingLeadId].filter((id) => id && id !== byUserId))];
  return userIds.length ? { userIds } : { userIds: [], reason: "This report is yours to write" };
}

module.exports = { sessionState, reportProblems, hasContent, taskState, REPORT_FIELDS, workState, sessionDaysLate, taskDaysLate, reportReminderTargets, dayDiff };
