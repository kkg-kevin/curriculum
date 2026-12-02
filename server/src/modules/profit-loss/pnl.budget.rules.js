// Profit & loss, phase 3 — budgets, the rules that need no database (tested in
// test/profit-loss.test.js). A budget is what a record (a bootcamp run, a hub, a family, a
// competition, an event) is expected to cost and bring in; it is shown against what the P&L lines
// say actually happened, and never counted in the P&L's totals.
//
// A budget line: { id, category, label, basis, amount }
//   category  an expense category (Expenses → Settings) or one of the P&L's own kinds below —
//             the actual cost of a line is everything of that category on the record
//   basis     fixed | per_learner | per_session | per_day — amount × the record's quantity
// Expected money in (optional): { basis: fixed | per_learner, amount }.

const BASES = {
  fixed: { label: "A fixed amount", quantity: null },
  per_learner: { label: "Per learner", quantity: "learners" },
  per_session: { label: "Per session", quantity: "sessions" },
  per_day: { label: "Per day", quantity: "days" },
};
const REVENUE_BASES = ["fixed", "per_learner"];

// The P&L's own kinds of cost (pnl.rules.js KINDS) a line can be for.
const SYSTEM_CATEGORIES = [
  { key: "teaching", label: "Teaching pay" },
  { key: "mentor_pay", label: "Mentor pay" },
  { key: "hub_shares", label: "Partner hubs' share" },
  { key: "commissions", label: "Affiliate commissions" },
];
const SYSTEM_KEYS = new Set(SYSTEM_CATEGORIES.map((c) => c.key));

// Records that can have a budget, the programme each belongs to, and the period it's measured over
// by default (one-off things over their life, ongoing ones over the calendar year).
const RECORD_TYPES = {
  bootcamp: { label: "Bootcamp run", programmes: ["bootcamp", "training"], period: "all" },
  competition: { label: "Competition", programmes: ["competition"], period: "all" },
  general_event: { label: "Event", programmes: ["event"], period: "all" },
  hub: { label: "Hub / school", programmes: ["hubs"], period: "year" },
  household: { label: "Home Learning family", programmes: ["home_learning"], period: "year" },
  club: { label: "Tech Club family", programmes: ["tech_club"], period: "year" },
};
const TEMPLATE_PROGRAMMES = ["bootcamp", "training", "competition", "event", "hubs", "home_learning", "tech_club"];
const PERIODS = ["all", "year"];
const MAX_LINES = 40;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fail = (message) => { throw Object.assign(new Error(message), { statusCode: 400 }); };

// Checks lines as typed: a known category, each category once (its actual costs can only go to one
// line), a basis, an amount of 0 or more. Returns the cleaned lines.
function cleanLines(lines, knownCategories) {
  if (!Array.isArray(lines)) return [];
  if (lines.length > MAX_LINES) fail(`A budget can have at most ${MAX_LINES} lines.`);
  const known = new Set([...SYSTEM_KEYS, ...knownCategories]);
  const seen = new Set();
  return lines.map((line, i) => {
    const category = String(line?.category || "");
    if (!known.has(category)) fail(`Line ${i + 1}: choose what kind of cost it is.`);
    if (seen.has(category)) fail(`Two lines are for the same kind of cost. Put them on one line (line ${i + 1}).`);
    seen.add(category);
    const basis = BASES[line.basis] ? line.basis : null;
    if (!basis) fail(`Line ${i + 1}: choose how it's worked out.`);
    const amount = Number(line.amount);
    if (!Number.isFinite(amount) || amount < 0) fail(`Line ${i + 1}: give an amount of 0 or more.`);
    return { id: String(line.id || `l${i + 1}`).slice(0, 40), category, label: String(line.label || "").trim().slice(0, 120) || null, basis, amount: round2(amount) };
  });
}

function cleanRevenue(revenue) {
  if (!revenue || revenue.amount === "" || revenue.amount == null) return null;
  const amount = Number(revenue.amount);
  if (!Number.isFinite(amount) || amount < 0) fail("Give the money expected in as 0 or more.");
  return { basis: REVENUE_BASES.includes(revenue.basis) ? revenue.basis : "fixed", amount: round2(amount) };
}

// Quantities to use: typed in beats worked out from the record. Blank or not a number = unknown.
function quantitiesOf(auto = {}, typed = {}) {
  const out = {};
  for (const key of ["learners", "sessions", "days"]) {
    const t = typed?.[key];
    const v = t !== undefined && t !== null && t !== "" ? Number(t) : auto?.[key];
    out[key] = Number.isFinite(Number(v)) && v !== null && v !== undefined && Number(v) >= 0 ? Number(v) : null;
  }
  return out;
}

// What one line plans: its amount × the quantity its basis needs (null when that quantity is
// unknown — "needs a number").
function plannedOf(line, quantities) {
  const need = BASES[line.basis]?.quantity;
  if (!need) return { quantity: null, planned: round2(line.amount), missing: null };
  const q = quantities?.[need];
  if (q === null || q === undefined) return { quantity: null, planned: null, missing: need };
  return { quantity: q, planned: round2(line.amount * q), missing: null };
}

// A cost line's category, as a budget line names it: the P&L's own kinds by their kind, expense
// claims and costs paid directly by their category ("uncategorised" without one).
const categoryOfLine = (l) => (SYSTEM_KEYS.has(l.kind) ? l.kind : l.category || "uncategorised");

// The budget against the record's P&L lines. `alertPercent`: over by more than this = alert.
function compare(budget, quantities, recordLines, { alertPercent = 10 } = {}) {
  const lines = budget.lines || [];
  const actualBy = new Map();
  let moneyIn = 0;
  for (const l of recordLines) {
    if (l.side === "in") { moneyIn += Number(l.amount); continue; }
    const key = categoryOfLine(l);
    actualBy.set(key, (actualBy.get(key) || 0) + Number(l.amount));
  }
  const used = new Set();
  const rows = lines.map((line) => {
    const p = plannedOf(line, quantities);
    const actual = round2(actualBy.get(line.category) || 0);
    used.add(line.category);
    const difference = p.planned === null ? null : round2(actual - p.planned);
    return { ...line, ...p, actual, difference, state: p.planned === null ? "needs_number" : actual > p.planned + 0.004 ? "over" : "within" };
  });
  const otherCategories = [...actualBy.entries()].filter(([key]) => !used.has(key)).map(([category, amount]) => ({ category, amount: round2(amount) }));
  const other = round2(otherCategories.reduce((s, c) => s + c.amount, 0));
  const plannedCosts = round2(rows.reduce((s, r) => s + (r.planned || 0), 0));
  const actualCosts = round2(rows.reduce((s, r) => s + r.actual, 0) + other);
  const rev = budget.revenue ? plannedRevenue(budget.revenue, quantities) : null;
  const threshold = plannedCosts * (1 + Math.max(0, Number(alertPercent) || 0) / 100);
  const missing = [...new Set(rows.map((r) => r.missing).filter(Boolean))];
  return {
    lines: rows,
    other: { amount: other, categories: otherCategories },
    costs: { planned: plannedCosts, actual: actualCosts, difference: round2(actualCosts - plannedCosts), used: plannedCosts > 0 ? Math.round((actualCosts / plannedCosts) * 1000) / 10 : null },
    moneyIn: { planned: rev?.planned ?? null, actual: round2(moneyIn), missing: rev?.missing || null },
    profit: { planned: rev && rev.planned !== null ? round2(rev.planned - plannedCosts) : null, actual: round2(moneyIn - actualCosts) },
    state: actualCosts <= 0 ? "nothing_yet" : actualCosts > plannedCosts + 0.004 ? "over" : "within",
    alert: Number(alertPercent) > 0 && plannedCosts > 0 && actualCosts > threshold + 0.004,
    missing,
  };
}

function plannedRevenue(revenue, quantities) {
  if (revenue.basis === "per_learner") {
    if (quantities?.learners === null || quantities?.learners === undefined) return { planned: null, missing: "learners" };
    return { planned: round2(revenue.amount * quantities.learners), missing: null };
  }
  return { planned: round2(revenue.amount), missing: null };
}

// Days from a start to an end date, both counted (a one-day event is 1).
function daysOf(start, end) {
  if (!start) return null;
  const a = String(start).slice(0, 10);
  const b = String(end || start).slice(0, 10);
  const n = Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000) + 1;
  return n > 0 ? n : null;
}

module.exports = {
  BASES, REVENUE_BASES, SYSTEM_CATEGORIES, SYSTEM_KEYS, RECORD_TYPES, TEMPLATE_PROGRAMMES, PERIODS, MAX_LINES,
  cleanLines, cleanRevenue, quantitiesOf, plannedOf, categoryOfLine, compare, plannedRevenue, daysOf,
};
