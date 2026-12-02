// Profit & loss — the rules that need no database (modules/profit-loss/pnl.rules.js): which money
// counts, periods, totals per programme / record / month, and spreading a part payment over an
// expense claim's lines.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/modules/profit-loss/pnl.rules");

const line = (side, kind, amount, extra = {}) => ({ side, kind, amount, date: "2026-11-10", programme: "hubs", recordType: "hub", recordId: "h1", ...extra });

test("the user's example: a hub training invoiced 12,000 with 1,000 transport is 11,000 profit", () => {
  const lines = [line("in", "invoices", 12000), line("out", "expenses", 1000)];
  assert.deepEqual(R.totalsOf(lines), { moneyIn: 12000, costs: 1000, profit: 11000, margin: 91.7 });
  const [hub] = R.byRecord(lines);
  assert.equal(hub.recordId, "h1");
  assert.equal(hub.profit, 11000);
});

test("drafts, cancelled and void invoices never count; nor do family credits (held until spent)", () => {
  for (const status of ["issued", "partially_paid", "paid", "overdue"]) assert.equal(R.isCountedInvoice({ status, invoiceType: "bootcamp" }), true);
  for (const status of ["draft", "cancelled", "void"]) assert.equal(R.isCountedInvoice({ status, invoiceType: "bootcamp" }), false);
  assert.equal(R.isCountedInvoice({ status: "paid", invoiceType: "credits" }), false);
});

test("only payments that brought money in count as cash", () => {
  assert.equal(R.isCashPayment({ status: "successful", paymentMethod: "mpesa_manual" }), true);
  assert.equal(R.isCashPayment({ status: "pending", paymentMethod: "cash" }), false);
  for (const m of ["credits", "affiliate_credit", "hub_credit"]) {
    assert.equal(R.isCashPayment({ status: "successful", paymentMethod: m }), false, m);
    assert.equal(R.isCashPayment({ status: "successful", provider: m, paymentMethod: "other" }), false, m);
  }
});

test("a refund is negative money in; no money in means no margin", () => {
  const t = R.totalsOf([line("in", "invoices", 5000), line("in", "refunds", -2000), line("out", "mentor_pay", 1000)]);
  assert.deepEqual(t, { moneyIn: 3000, costs: 1000, profit: 2000, margin: 66.7 });
  assert.equal(R.totalsOf([line("out", "expenses", 300)]).margin, null);
});

test("costs are counted by kind, every kind listed", () => {
  const byKind = R.costsByKind([line("out", "teaching", 100), line("out", "teaching", 50), line("out", "expenses", 20), line("in", "invoices", 999)]);
  assert.deepEqual(byKind.map((k) => k.key), R.COST_KINDS);
  assert.equal(byKind.find((k) => k.key === "teaching").amount, 150);
  assert.equal(byKind.find((k) => k.key === "expenses").amount, 20);
  assert.equal(byKind.find((k) => k.key === "commissions").amount, 0);
});

test("programmes come in a fixed order, only those with anything", () => {
  const rows = R.byProgramme([
    line("out", "expenses", 10, { programme: "overheads", recordType: "overhead", recordId: "general" }),
    line("in", "invoices", 100, { programme: "bootcamp", recordId: "b1", recordType: "bootcamp" }),
    line("in", "invoices", 50, { programme: "bootcamp", recordId: "b2", recordType: "bootcamp" }),
  ]);
  assert.deepEqual(rows.map((r) => r.key), ["bootcamp", "overheads"]);
  assert.equal(rows[0].records, 2);
  assert.equal(rows[1].profit, -10);
});

test("lines group by month across the twelve months of the chart", () => {
  const months = R.trendMonths("2026-12-02");
  assert.equal(months.length, 12);
  assert.equal(months[0], "2026-01");
  assert.equal(months[11], "2026-12");
  const rows = R.byMonth([line("in", "invoices", 100, { date: "2026-03-31" }), line("out", "teaching", 40, { date: "2026-03-01" }), line("in", "invoices", 7, { date: "2025-12-31" })], months);
  assert.deepEqual(rows[2], { month: "2026-03", moneyIn: 100, costs: 40, profit: 60 });
  assert.equal(rows.reduce((s, r) => s + r.moneyIn, 0), 100);
  assert.deepEqual(R.trendMonths("2026-03-15").slice(0, 2), ["2025-04", "2025-05"]);
});

test("named periods follow the Kenyan calendar", () => {
  const today = "2026-12-02";
  assert.deepEqual(R.periodRange("month", today), { from: "2026-12-01", to: today });
  assert.deepEqual(R.periodRange("last_month", today), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(R.periodRange("quarter", today), { from: "2026-10-01", to: today });
  assert.deepEqual(R.periodRange("last_quarter", today), { from: "2026-07-01", to: "2026-09-30" });
  assert.deepEqual(R.periodRange("year", today), { from: "2026-01-01", to: today });
  assert.deepEqual(R.periodRange("last_year", today), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(R.periodRange("last_month", "2026-01-15"), { from: "2025-12-01", to: "2025-12-31" });
  assert.deepEqual(R.periodRange("12_months", today), { from: "2026-01-01", to: today });
});

test("the period before: the same months for a period from the 1st, else the same days just before", () => {
  // Last month against the whole month before it.
  assert.deepEqual(R.previousRange("2026-11-01", "2026-11-30"), { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(R.previousRange("2026-03-01", "2026-03-31"), { from: "2026-02-01", to: "2026-02-28" });
  // This month so far against the same days of last month.
  assert.deepEqual(R.previousRange("2026-12-01", "2026-12-02"), { from: "2026-11-01", to: "2026-11-02" });
  assert.deepEqual(R.previousRange("2026-03-01", "2026-03-30"), { from: "2026-02-01", to: "2026-02-28" });
  // A quarter, a year, January back into December.
  assert.deepEqual(R.previousRange("2026-07-01", "2026-09-30"), { from: "2026-04-01", to: "2026-06-30" });
  assert.deepEqual(R.previousRange("2026-01-01", "2026-12-02"), { from: "2025-01-01", to: "2025-12-02" });
  assert.deepEqual(R.previousRange("2026-01-01", "2026-01-31"), { from: "2025-12-01", to: "2025-12-31" });
  // Any other dates: the same number of days just before.
  assert.deepEqual(R.previousRange("2026-11-10", "2026-11-19"), { from: "2026-10-31", to: "2026-11-09" });
});

test("dates are Kenyan days", () => {
  assert.equal(R.kenyaDay(new Date("2026-11-30T21:30:00Z")), "2026-12-01");
  assert.equal(R.kenyaDay("2026-05-04"), "2026-05-04");
  assert.equal(R.kenyaDay(null), null);
  assert.equal(R.inRange("2026-05-04", "2026-05-01", "2026-05-31"), true);
  assert.equal(R.inRange(null, "2026-05-01", "2026-05-31"), false);
});

test("a part payment on an expense claim is spread over its lines", () => {
  // Claim approved for 1,500 (lines 1,000 + 500), 600 paid so far.
  assert.equal(R.shareOfPayment(600, 1000, 1500), 400);
  assert.equal(R.shareOfPayment(600, 500, 1500), 200);
  assert.equal(R.shareOfPayment(600, 500, 0), 0);
});

test("invoice types fall to their programme; anything unknown is other income", () => {
  assert.equal(R.programmeOfInvoiceType("pathway_subscription"), "pathway");
  assert.equal(R.programmeOfInvoiceType("hub_subscription"), "hubs");
  assert.equal(R.programmeOfInvoiceType("mentor_booking"), "mentor");
  assert.equal(R.programmeOfInvoiceType("something_new"), "other");
  assert.ok(!R.INVOICE_LINK_TYPES.includes("qa_visit"));
});

// ---- Phase 2: costs paid directly, regular costs, category defaults, overheads ----------------------
const O = require("../src/modules/profit-loss/org-cost.rules");

test("a monthly cost keeps its day, falling back to the month's last", () => {
  assert.equal(O.nthDate("2026-01-31", "monthly", 1), "2026-02-28");
  assert.equal(O.nthDate("2026-01-31", "monthly", 2), "2026-03-31");
  assert.equal(O.nthDate("2026-11-15", "monthly", 2), "2027-01-15");
  assert.equal(O.nthDate("2026-01-05", "weekly", 2), "2026-01-19");
  assert.equal(O.nthDate("2026-02-10", "quarterly", 1), "2026-05-10");
  assert.equal(O.nthDate("2024-02-29", "yearly", 1), "2025-02-28");
});

test("a regular cost falls due up to today, never past its end, skipping dates deleted by hand", () => {
  const rent = { startOn: "2026-09-01", frequency: "monthly", endOn: null, skippedDates: ["2026-10-01"] };
  assert.deepEqual(O.dueDates(rent, "2026-12-02"), ["2026-09-01", "2026-11-01", "2026-12-01"]);
  assert.deepEqual(O.dueDates({ ...rent, endOn: "2026-11-15" }, "2026-12-02"), ["2026-09-01", "2026-11-01"]);
  assert.deepEqual(O.dueDates({ ...rent, startOn: "2027-01-01" }, "2026-12-02"), []);
  assert.equal(O.nextDate(rent, "2026-12-02"), "2027-01-01");
  assert.equal(O.nextDate({ ...rent, endOn: "2026-12-31" }, "2026-12-02"), null);
  assert.equal(O.dueDates({ startOn: "2000-01-01", frequency: "weekly" }, "2026-12-02").length, O.MAX_BACKFILL);
});

test("a cost counts on its record, else its programme, else its category's default, else nowhere", () => {
  const defaults = { fuel: "hubs", rent: "overheads" };
  assert.deepEqual(O.placementOf({ linkType: "hub", linkId: "h1", programme: "store", category: "fuel" }, defaults), { by: "link" });
  assert.deepEqual(O.placementOf({ linkType: "general" }, defaults), { by: "link" });
  assert.deepEqual(O.placementOf({ linkType: "hub", linkId: null, programme: "store" }, defaults), { by: "programme", programme: "store" });
  assert.deepEqual(O.placementOf({ category: "rent" }, defaults), { by: "category", programme: "overheads" });
  assert.deepEqual(O.placementOf({ category: "meals" }, defaults), { by: "none" });
});

test("overheads are shared by money in, or by fixed shares; what's left stays with Overheads", () => {
  const rows = [
    { key: "bootcamp", moneyIn: 30000, profit: 20000 },
    { key: "home_learning", moneyIn: 10000, profit: 5000 },
    { key: "store", moneyIn: 0, profit: -500 },
    { key: "overheads", moneyIn: 0, profit: -8000 },
  ];
  const byRevenue = O.shareOverheads(rows, { method: "revenue" });
  assert.deepEqual(byRevenue.shares, { bootcamp: 6000, home_learning: 2000 });
  assert.equal(byRevenue.shared, 8000);
  assert.equal(byRevenue.left, 0);
  const fixed = O.shareOverheads(rows, { method: "percent", percents: { bootcamp: 50, home_learning: 25, tech_club: 10 } });
  assert.deepEqual(fixed.shares, { bootcamp: 4000, home_learning: 2000 });
  assert.equal(fixed.left, 2000);
  assert.equal(O.shareOverheads(rows, { method: "none" }).shared, 0);
  assert.equal(O.shareOverheads(rows.filter((r) => r.key !== "overheads"), { method: "revenue" }).shared, 0);
});

test("fixed shares can't pass 100%; costs need a title, an amount and a date", () => {
  assert.match(O.splitProblem(O.cleanSplit({ method: "percent", percents: { bootcamp: 70, store: 40 } })), /more than 100/);
  assert.equal(O.splitProblem(O.cleanSplit({ method: "percent", percents: { bootcamp: 60, store: 40 } })), null);
  assert.ok(O.splitProblem(O.cleanSplit({ method: "percent", percents: {} })));
  assert.deepEqual(O.cleanSplit({ method: "percent", percents: { overheads: 50, bootcamp: "x" } }).percents, {});
  assert.equal(O.costProblem({ title: "Rent", amount: 25000, spentOn: "2026-12-01" }), null);
  assert.ok(O.costProblem({ title: "", amount: 25000, spentOn: "2026-12-01" }));
  assert.ok(O.costProblem({ title: "Rent", amount: 0, spentOn: "2026-12-01" }));
  assert.ok(O.costProblem({ title: "Rent", amount: 10, startOn: "2026-12-01", frequency: "daily" }, { schedule: true }));
  assert.ok(O.costProblem({ title: "Rent", amount: 10, startOn: "2026-12-01", endOn: "2026-11-01", frequency: "monthly" }, { schedule: true }));
  assert.ok(O.costProblem({ title: "Rent", amount: 10, spentOn: "2026-12-01", programme: "unlinked" }));
});

// ---- Phase 3: budgets, by hub ------------------------------------------------------------------------
const B = require("../src/modules/profit-loss/pnl.budget.rules");

test("budget lines: one per kind of cost, a known kind, a basis, an amount of 0 or more", () => {
  const ok = B.cleanLines([{ category: "teaching", basis: "per_session", amount: 1500, label: "Facilitators" }, { category: "transport", basis: "per_day", amount: 1000 }], ["transport"]);
  assert.equal(ok.length, 2);
  assert.equal(ok[0].label, "Facilitators");
  assert.throws(() => B.cleanLines([{ category: "teaching", basis: "fixed", amount: 1 }, { category: "teaching", basis: "fixed", amount: 2 }], []), /same kind/);
  assert.throws(() => B.cleanLines([{ category: "rockets", basis: "fixed", amount: 1 }], ["transport"]), /kind of cost/);
  assert.throws(() => B.cleanLines([{ category: "transport", basis: "hourly", amount: 1 }], ["transport"]), /how it's worked out/);
  assert.throws(() => B.cleanLines([{ category: "transport", basis: "fixed", amount: -5 }], ["transport"]), /0 or more/);
  assert.equal(B.cleanRevenue({ amount: "" }), null);
  assert.deepEqual(B.cleanRevenue({ basis: "per_learner", amount: 12000 }), { basis: "per_learner", amount: 12000 });
});

test("quantities typed in beat the record's own; a blank leaves it unknown", () => {
  assert.deepEqual(B.quantitiesOf({ learners: 20, days: 5, sessions: null }, { learners: "25", days: "" }), { learners: 25, sessions: null, days: 5 });
  assert.deepEqual(B.plannedOf({ basis: "per_day", amount: 1000 }, { days: 5 }), { quantity: 5, planned: 5000, missing: null });
  assert.deepEqual(B.plannedOf({ basis: "per_session", amount: 1500 }, { sessions: null }), { quantity: null, planned: null, missing: "sessions" });
  assert.equal(B.plannedOf({ basis: "fixed", amount: 15000 }, {}).planned, 15000);
  assert.equal(B.daysOf("2026-12-01", "2026-12-05"), 5);
  assert.equal(B.daysOf("2026-12-01", null), 1);
});

test("a bootcamp run against its budget: actual costs follow their kind, the rest is 'not in the budget'", () => {
  const budget = {
    lines: [
      { id: "a", category: "accommodation", label: "Venue", basis: "fixed", amount: 15000 },
      { id: "b", category: "materials", label: "Kits", basis: "per_learner", amount: 800 },
      { id: "c", category: "teaching", label: "Facilitators", basis: "per_day", amount: 3000 },
    ],
    revenue: { basis: "per_learner", amount: 12000 },
  };
  const q = { learners: 20, days: 5, sessions: null };
  const out = (side, kind, amount, category = null) => ({ side, kind, amount, category });
  const lines = [
    out("in", "invoices", 230000),
    out("out", "direct", 18000, "accommodation"),
    out("out", "expenses", 12000, "materials"),
    out("out", "teaching", 15000),
    out("out", "expenses", 1000, "transport"),
  ];
  const c = B.compare(budget, q, lines, { alertPercent: 10 });
  assert.deepEqual(c.lines.map((l) => [l.planned, l.actual, l.state]), [[15000, 18000, "over"], [16000, 12000, "within"], [15000, 15000, "within"]]);
  assert.deepEqual(c.other, { amount: 1000, categories: [{ category: "transport", amount: 1000 }] });
  assert.deepEqual(c.costs, { planned: 46000, actual: 46000, difference: 0, used: 100 });
  assert.equal(c.state, "within");
  assert.deepEqual(c.moneyIn, { planned: 240000, actual: 230000, missing: null });
  assert.deepEqual(c.profit, { planned: 194000, actual: 184000 });
  assert.equal(c.alert, false);
  // 10% over raises the alert; just over does not.
  const over = B.compare(budget, q, [...lines, out("out", "direct", 5000, "printing")], { alertPercent: 10 });
  assert.equal(over.state, "over");
  assert.equal(over.alert, true);
  const bit = B.compare(budget, q, [...lines, out("out", "direct", 2000, "printing")], { alertPercent: 10 });
  assert.equal(bit.state, "over");
  assert.equal(bit.alert, false);
  assert.equal(B.compare(budget, q, [...lines, out("out", "direct", 5000, "printing")], { alertPercent: 0 }).alert, false);
  // A missing number: the line plans nothing and says so.
  const noDays = B.compare(budget, { learners: 20, days: null }, lines);
  assert.equal(noDays.lines[2].state, "needs_number");
  assert.deepEqual(noDays.missing, ["days"]);
  assert.equal(B.compare(budget, q, []).state, "nothing_yet");
});

test("lines group by hub, the ones with no hub last", () => {
  const rows = R.byHub([line("in", "invoices", 100, { hubId: "h1" }), line("out", "expenses", 30, { hubId: null }), line("in", "invoices", 500, { hubId: "h2" }), line("out", "teaching", 20, { hubId: "h1" })]);
  assert.deepEqual(rows.map((r) => [r.hubId, r.profit]), [["h2", 500], ["h1", 80], [null, -30]]);
});
