// Profit & loss, phase 2 — the rules that need no database (tested in test/profit-loss.test.js):
// when a regular cost falls due, where a cost counts when nobody linked it, and how overheads are
// shared across programmes.

const FREQUENCIES = {
  weekly: { label: "Every week", months: 0, days: 7 },
  monthly: { label: "Every month", months: 1 },
  quarterly: { label: "Every 3 months", months: 3 },
  yearly: { label: "Every year", months: 12 },
};
const PAYMENT_METHODS = ["mpesa", "bank", "cash", "card", "other"];
const MAX_BACKFILL = 400;

const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const pad = (n) => String(n).padStart(2, "0");

// The n-th date of a schedule (n = 0 is its first). Monthly dates keep the first date's day,
// falling back to the month's last day (31 Jan → 28 Feb → 31 Mar).
function nthDate(startOn, frequency, n) {
  const f = FREQUENCIES[frequency] || FREQUENCIES.monthly;
  if (f.days) {
    const d = new Date(`${startOn}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + f.days * n);
    return d.toISOString().slice(0, 10);
  }
  const y = Number(startOn.slice(0, 4));
  const m = Number(startOn.slice(5, 7)) - 1 + f.months * n;
  const day = Number(startOn.slice(8, 10));
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12 + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(day, lastDayOf(yy, mm)))}`;
}

// Every date a schedule falls due up to `upTo` (never after its end), minus the dates whose cost
// was deleted by hand. At most MAX_BACKFILL at once.
function dueDates(schedule, upTo) {
  const skipped = new Set(schedule.skippedDates || []);
  const out = [];
  for (let n = 0; n < 5000 && out.length < MAX_BACKFILL; n += 1) {
    const date = nthDate(String(schedule.startOn).slice(0, 10), schedule.frequency, n);
    if (date > upTo) break;
    if (schedule.endOn && date > String(schedule.endOn).slice(0, 10)) break;
    if (!skipped.has(date)) out.push(date);
  }
  return out;
}

// The next date after `after` (null once it has ended).
function nextDate(schedule, after) {
  for (let n = 0; n < 5000; n += 1) {
    const date = nthDate(String(schedule.startOn).slice(0, 10), schedule.frequency, n);
    if (schedule.endOn && date > String(schedule.endOn).slice(0, 10)) return null;
    if (date > after) return date;
  }
  return null;
}

// Where a cost counts: its own record first, else the whole programme chosen for it, else its
// category's default (Profit & loss → Settings), else nowhere ("Not linked").
function placementOf(item, categoryProgrammes = {}) {
  if (item.linkType && (item.linkType === "general" || item.linkId)) return { by: "link" };
  if (item.programme) return { by: "programme", programme: item.programme };
  const fallback = item.category ? categoryProgrammes[item.category] : null;
  if (fallback) return { by: "category", programme: fallback };
  return { by: "none" };
}

// Programmes a cost can be put on as a whole, and those that can carry a share of overheads.
const PLACEABLE = ["bootcamp", "training", "home_learning", "tech_club", "pathway", "mentor", "competition", "event", "hubs", "store", "overheads"];
const SHARE_TARGETS = PLACEABLE.filter((k) => k !== "overheads");

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// The overhead split as stored, made safe: { method: none | revenue | percent, percents }.
function cleanSplit(split) {
  const method = ["revenue", "percent"].includes(split?.method) ? split.method : "none";
  const percents = {};
  for (const key of SHARE_TARGETS) {
    const v = Number(split?.percents?.[key]);
    if (Number.isFinite(v) && v > 0) percents[key] = Math.min(100, Math.round(v * 10) / 10);
  }
  return { method, percents };
}

function splitProblem(split) {
  if (split.method !== "percent") return null;
  const total = Object.values(split.percents).reduce((s, v) => s + v, 0);
  if (total > 100.0001) return `The shares add up to ${Math.round(total * 10) / 10}%. They can't be more than 100%.`;
  if (total <= 0) return "Give at least one programme a share, or choose another way to share overheads.";
  return null;
}

// Shares out the Overheads programme's net cost (its costs less any money it took in) over the
// programmes in `rows` ({ key, moneyIn, profit }):
//   revenue  in proportion to each programme's money in (programmes with none carry none)
//   percent  each programme its fixed share; a share for a programme with nothing in the period,
//            and whatever the shares leave, stay with Overheads
// Returns each programme's share, and what was shared and left.
function shareOverheads(rows, split) {
  const s = cleanSplit(split);
  const overheads = rows.find((r) => r.key === "overheads");
  const cost = overheads ? Math.max(0, -Number(overheads.profit)) : 0;
  const shares = {};
  if (s.method === "none" || cost <= 0) return { method: s.method, cost: round2(cost), shares, shared: 0, left: round2(cost) };
  const targets = rows.filter((r) => SHARE_TARGETS.includes(r.key));
  if (s.method === "revenue") {
    const base = targets.reduce((sum, r) => sum + Math.max(0, Number(r.moneyIn)), 0);
    if (base > 0) for (const r of targets) if (r.moneyIn > 0) shares[r.key] = round2(cost * (Number(r.moneyIn) / base));
  } else {
    for (const r of targets) if (s.percents[r.key]) shares[r.key] = round2(cost * (s.percents[r.key] / 100));
  }
  const shared = round2(Object.values(shares).reduce((sum, v) => sum + v, 0));
  return { method: s.method, cost: round2(cost), shares, shared, left: round2(cost - shared) };
}

// Checks a cost (or a regular cost) as typed. Returns the first problem, or null.
function costProblem(input, { schedule = false } = {}) {
  if (!String(input.title || "").trim()) return "Say what the cost was.";
  if (!(Number(input.amount) > 0)) return "Give an amount above 0.";
  const dateKey = schedule ? "startOn" : "spentOn";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input[dateKey] || ""))) return schedule ? "Give the first date." : "Give the date it was spent.";
  if (schedule) {
    if (!FREQUENCIES[input.frequency]) return "Choose how often it repeats.";
    if (input.endOn && input.endOn < input.startOn) return "The last date can't be before the first.";
  } else if (input.status === "paid" && input.paidOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn)) return "Give the date it was paid.";
  if (input.programme && !PLACEABLE.includes(input.programme)) return "Choose a programme from the list.";
  if (input.paymentMethod && !PAYMENT_METHODS.includes(input.paymentMethod)) return "Choose how it was paid.";
  return null;
}

module.exports = {
  FREQUENCIES, PAYMENT_METHODS, MAX_BACKFILL, PLACEABLE, SHARE_TARGETS,
  nthDate, dueDates, nextDate, placementOf, cleanSplit, splitProblem, shareOverheads, costProblem,
};
