// Profit & loss — the rules that need no database (tested in test/profit-loss.test.js). The
// sources (pnl.sources.js) turn invoices, payments, claims, bookings, commissions and expenses into
// LINES; these rules decide what a line belongs to and add them up.
//
// A line: { side: "in" | "out", kind, amount, date ("YYYY-MM-DD", Kenyan), programme, recordType,
//           recordId, hubId, title, sub, source: { type, id } }
//   side "in"   money in — an invoice (earned) or a payment (cash); a refund is a negative "in"
//   side "out"  a cost — teaching pay, mentor pay, a partner hub's share, a commission, an expense
// Two views of the same records (the user's choice, 2 Dec 2026):
//   earned  invoices on the day they were issued, costs on the day they were incurred / approved
//   cash    money actually received and paid out, on the day it moved
// Nothing here is stored: every figure is worked out from the records each time.

const PROGRAMMES = [
  { key: "bootcamp", label: "Bootcamps" },
  { key: "training", label: "Training (TOT)" },
  { key: "home_learning", label: "Home Learning" },
  { key: "tech_club", label: "Tech Clubs" },
  { key: "pathway", label: "Pathways" },
  { key: "mentor", label: "Mentor sessions" },
  { key: "competition", label: "Competitions" },
  { key: "event", label: "Events" },
  { key: "hubs", label: "Schools & hubs" },
  { key: "store", label: "Store" },
  { key: "credits", label: "Family credits bought" },
  { key: "other", label: "Other income" },
  { key: "overheads", label: "Overheads" },
  { key: "unlinked", label: "Not linked" },
];
const PROGRAMME_KEYS = PROGRAMMES.map((p) => p.key);
const programmeLabel = (key) => PROGRAMMES.find((p) => p.key === key)?.label || "Other";

// What a cost is (side "out") and what money in is (side "in").
const KINDS = {
  invoices: { side: "in", label: "Invoices" },
  payments: { side: "in", label: "Payments received" },
  refunds: { side: "in", label: "Refunds" },
  teaching: { side: "out", label: "Teaching pay" },
  mentor_pay: { side: "out", label: "Mentor pay" },
  hub_shares: { side: "out", label: "Partner hubs' share" },
  commissions: { side: "out", label: "Affiliate commissions" },
  expenses: { side: "out", label: "Expense claims" },
  direct: { side: "out", label: "Costs paid directly" },
};
const COST_KINDS = Object.keys(KINDS).filter((k) => KINDS[k].side === "out");

// The parts of Overheads (work for the whole organisation).
const OVERHEADS = {
  quality: "Quality & support",
  sales: "Sales & marketing",
  general: "General work",
};

// What an invoice may be linked to by hand (billing_invoices.linkType); "general" = income not tied
// to one record. A subset of what an expense can be linked to (expense.links.js).
const INVOICE_LINK_TYPES = ["household", "club", "class", "hub", "mentor_booking", "bootcamp", "competition", "general_event"];
const GENERAL = "general";

// Invoice types and the programme they belong to, when nothing more specific is known.
const INVOICE_PROGRAMME = {
  bootcamp: "bootcamp",
  home_learning: "home_learning",
  tech_club: "tech_club",
  pathway: "pathway",
  pathway_subscription: "pathway",
  mentor_booking: "mentor",
  competition: "competition",
  store_order: "store",
  hub_subscription: "hubs",
  hub_usage: "hubs",
  learner_term: "hubs",
  course_module: "hubs",
};
const programmeOfInvoiceType = (type) => INVOICE_PROGRAMME[type] || "other";

// Invoices that never count: not yet sent, or called off. Credits are money held for families
// until spent (counted when a mentor session is booked with them, never twice).
const COUNTED_INVOICE_STATUSES = ["issued", "partially_paid", "paid", "overdue"];
const isCountedInvoice = (inv) => COUNTED_INVOICE_STATUSES.includes(inv.status) && inv.invoiceType !== "credits";

// Payments that bring no money in: paid from family credits (the money came when they were bought),
// an affiliate's commission credited on their own invoice, a partner hub's share credited on theirs.
const NON_CASH_METHODS = new Set(["credits", "affiliate_credit", "hub_credit"]);
const isCashPayment = (p) => p.status === "successful" && !NON_CASH_METHODS.has(p.paymentMethod) && !NON_CASH_METHODS.has(p.provider);

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// "YYYY-MM-DD" in Kenya (UTC+3, no daylight saving). A date-only string is taken as it is.
function kenyaDay(value) {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}
const inRange = (day, from, to) => !!day && day >= from && day <= to;

function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const daysBetween = (from, to) => Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000);

const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// The period just before, for "since last period". A period starting on the 1st of a month is
// compared with the same months before it — the whole month when it ends on a month's last day,
// else the same days of it (1–2 Dec against 1–2 Nov; November against October; a quarter against
// the quarter before). Any other period: the same number of days just before.
function previousRange(from, to) {
  if (from.endsWith("-01")) {
    const fy = Number(from.slice(0, 4)); const fm = Number(from.slice(5, 7));
    const ty = Number(to.slice(0, 4)); const tm = Number(to.slice(5, 7)); const td = Number(to.slice(8, 10));
    const span = (ty - fy) * 12 + (tm - fm) + 1;
    const shift = (y, m) => { const d = new Date(Date.UTC(y, m - 1 - span, 1)); return [d.getUTCFullYear(), d.getUTCMonth() + 1]; };
    const [py, pm] = shift(fy, fm);
    const [qy, qm] = shift(ty, tm);
    const endDay = td === lastDayOf(ty, tm) ? lastDayOf(qy, qm) : Math.min(td, lastDayOf(qy, qm));
    const pad = (n) => String(n).padStart(2, "0");
    return { from: `${py}-${pad(pm)}-01`, to: `${qy}-${pad(qm)}-${pad(endDay)}` };
  }
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

// Every month from the one holding `from` to the one holding `to`: ["2026-01", …].
function monthsBetween(from, to) {
  const out = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

// The twelve months ending with the one `to` is in — the chart.
function trendMonths(to) {
  const y = Number(to.slice(0, 4));
  const m = Number(to.slice(5, 7));
  const start = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 7);
  return monthsBetween(`${start}-01`, to);
}

// A period asked for by name, on the Kenyan calendar.
function periodRange(period, today) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const monthStart = (yy, mm) => new Date(Date.UTC(yy, mm - 1, 1)).toISOString().slice(0, 10);
  const monthEnd = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
  switch (period) {
    case "last_month": return { from: monthStart(y, m - 1), to: monthEnd(y, m - 1) };
    case "quarter": { const q = Math.floor((m - 1) / 3) * 3 + 1; return { from: monthStart(y, q), to: today }; }
    case "last_quarter": { const q = Math.floor((m - 1) / 3) * 3 + 1; return { from: monthStart(y, q - 3), to: monthEnd(y, q - 1) }; }
    case "year": return { from: `${y}-01-01`, to: today };
    case "last_year": return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case "12_months": return { from: addDays(monthStart(y, m - 11), 0), to: today };
    case "all": return { from: "2000-01-01", to: today };
    case "month":
    default: return { from: monthStart(y, m), to: today };
  }
}

const signed = (line) => (line.side === "in" ? Number(line.amount) : -Number(line.amount));
const marginOf = (moneyIn, profit) => (moneyIn > 0 ? Math.round((profit / moneyIn) * 1000) / 10 : null);

function totalsOf(lines) {
  let moneyIn = 0;
  let costs = 0;
  for (const l of lines) {
    if (l.side === "in") moneyIn += Number(l.amount);
    else costs += Number(l.amount);
  }
  moneyIn = round2(moneyIn);
  costs = round2(costs);
  const profit = round2(moneyIn - costs);
  return { moneyIn, costs, profit, margin: marginOf(moneyIn, profit) };
}

function costsByKind(lines) {
  const out = Object.fromEntries(COST_KINDS.map((k) => [k, 0]));
  for (const l of lines) if (l.side === "out") out[l.kind] = (out[l.kind] || 0) + Number(l.amount);
  return COST_KINDS.map((key) => ({ key, label: KINDS[key].label, amount: round2(out[key]) }));
}

// One row per programme that has anything in the period, in the PROGRAMMES order.
function byProgramme(lines) {
  const groups = new Map();
  for (const l of lines) {
    const g = groups.get(l.programme) || { lines: [], records: new Set() };
    g.lines.push(l);
    g.records.add(`${l.recordType || ""}:${l.recordId || ""}`);
    groups.set(l.programme, g);
  }
  return PROGRAMMES.filter((p) => groups.has(p.key)).map((p) => {
    const g = groups.get(p.key);
    return { key: p.key, label: p.label, ...totalsOf(g.lines), costsByKind: costsByKind(g.lines), records: g.records.size, lines: g.lines.length };
  });
}

// One row per record of a programme (a bootcamp run, a hub, a family…), biggest money first.
function byRecord(lines) {
  const groups = new Map();
  for (const l of lines) {
    const key = `${l.recordType || ""}:${l.recordId || ""}`;
    const g = groups.get(key) || { recordType: l.recordType || null, recordId: l.recordId || null, lines: [] };
    g.lines.push(l);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({
    recordType: g.recordType, recordId: g.recordId, ...totalsOf(g.lines), costsByKind: costsByKind(g.lines), lines: g.lines.length,
  })).sort((a, b) => (b.moneyIn + b.costs) - (a.moneyIn + a.costs));
}

// Money in, costs and profit per month.
function byMonth(lines, months) {
  const out = new Map(months.map((m) => [m, { month: m, moneyIn: 0, costs: 0 }]));
  for (const l of lines) {
    const row = out.get(String(l.date).slice(0, 7));
    if (!row) continue;
    if (l.side === "in") row.moneyIn += Number(l.amount);
    else row.costs += Number(l.amount);
  }
  return [...out.values()].map((r) => ({ month: r.month, moneyIn: round2(r.moneyIn), costs: round2(r.costs), profit: round2(r.moneyIn - r.costs) }));
}

const linesIn = (lines, from, to) => lines.filter((l) => inRange(l.date, from, to));

// One row per hub the lines name (and one for lines with no hub), biggest money first.
function byHub(lines) {
  const groups = new Map();
  for (const l of lines) {
    const key = l.hubId || "";
    (groups.get(key) || groups.set(key, []).get(key)).push(l);
  }
  return [...groups.entries()].map(([hubId, ls]) => ({ hubId: hubId || null, ...totalsOf(ls), costsByKind: costsByKind(ls), lines: ls.length }))
    .sort((a, b) => (a.hubId ? 0 : 1) - (b.hubId ? 0 : 1) || (b.moneyIn + b.costs) - (a.moneyIn + a.costs));
}

// Spreads what was paid on a claim over its lines, in proportion to each line's share of what was
// approved — for the cash view of an expense claim paid in parts.
function shareOfPayment(paymentAmount, lineAmount, approvedAmount) {
  const approved = Number(approvedAmount) || 0;
  if (approved <= 0) return 0;
  return round2(Number(paymentAmount) * (Number(lineAmount) / approved));
}

module.exports = {
  PROGRAMMES, PROGRAMME_KEYS, KINDS, COST_KINDS, OVERHEADS, INVOICE_LINK_TYPES, GENERAL,
  programmeLabel, programmeOfInvoiceType, isCountedInvoice, isCashPayment, NON_CASH_METHODS,
  round2, kenyaDay, inRange, addDays, previousRange, monthsBetween, trendMonths, periodRange,
  signed, marginOf, totalsOf, costsByKind, byProgramme, byRecord, byMonth, byHub, linesIn, shareOfPayment,
};
