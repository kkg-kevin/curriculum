const test = require("node:test");
const assert = require("node:assert/strict");

// A class's calendar stays inside its programme's run (4 Dec 2026) — timetable.service.js.
const T = require("../src/modules/timetable/timetable.service");

test("dates are read whatever form they're stored in, never as no limit", () => {
  assert.equal(T.dayOf("2026-11-20"), "2026-11-20");
  assert.equal(T.dayOf("2026-11-20T00:00:00.000Z"), "2026-11-20");
  assert.equal(T.dayOf(new Date("2026-11-20T00:00:00Z")), "2026-11-20");
  assert.equal(T.dayOf(""), null);
  assert.equal(T.dayOf("not a date"), null);
});

test("a bootcamp run: nothing after its last day", () => {
  const run = [{ name: "Run", startDate: "2026-11-02", endDate: "2026-11-20", breakStartDate: "", breakEndDate: "" }];
  assert.equal(T.isDateSchedulable("2026-11-02", run), true);
  assert.equal(T.isDateSchedulable("2026-11-20", run), true);
  assert.equal(T.isDateSchedulable("2026-11-21", run), false);
  assert.equal(T.isDateSchedulable("2026-12-01", run), false);
  assert.equal(T.isDateSchedulable("2026-11-01", run), false);
});

test("a moved session stays inside the run's whole span", () => {
  const terms = [
    { name: "Term 1", startDate: "2026-01-05", endDate: "2026-04-03", breakStartDate: "2026-02-20", breakEndDate: "2026-02-24" },
    { name: "Term 2", startDate: "2026-05-04", endDate: "2026-08-07" },
  ];
  const span = T.runSpan(terms);
  assert.deepEqual(span, { from: "2026-01-05", to: "2026-08-07" });
  assert.equal(T.insideSpan("2026-02-21", span), true, "a make-up day in a break is allowed");
  assert.equal(T.insideSpan("2026-08-08", span), false);
  assert.equal(T.insideSpan("2026-12-01", T.runSpan([{ startDate: "2026-11-02", endDate: "2026-11-20" }])), false);
});

test("no dates set: no limit; terms with no readable dates: nothing", () => {
  assert.equal(T.runSpan([]), null);
  assert.equal(T.insideSpan("2030-01-01", null), true);
  const unreadable = T.runSpan([{ name: "Term 1", startDate: "", endDate: "" }]);
  assert.equal(T.insideSpan("2026-11-10", unreadable), false);
});
