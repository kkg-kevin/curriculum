const crypto = require("crypto");
const db = require("../../config/db");
const BR = require("./pnl.budget.rules");
const PR = require("./pnl.rules");
const Costs = require("./pnl.costs");
const PnlService = require("./pnl.service");
const { workspaceFromKey } = require("./pnl.links");
const Links = require("../expenses/expense.links");
const NotificationService = require("../notifications/notification.service");

// Profit & loss, phase 3 (2 Dec 2026): budgets. A cost template per programme (the lines a bootcamp
// run, an event, a hub… usually has) and a budget per record, started from its programme's
// template. Each budget is shown against the record's actual P&L lines (earned view): its whole life
// for a run, a competition or an event, this calendar year for a hub or a family. Never in the P&L
// totals. When a record's costs pass its budget by Settings' percentage, the admins are told once
// (and again only after it has come back under).

const TEMPLATES = "pnl_cost_templates";
const BUDGETS = "pnl_budgets";

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const parse = (v) => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
const today = () => PR.kenyaDay(new Date());

const shapeTemplate = (row, programme) => ({
  programme: row?.programme || programme,
  label: PR.programmeLabel(row?.programme || programme),
  lines: parse(row?.lines) || [],
  revenue: parse(row?.revenue) || null,
  updatedAt: row?.updatedAt || null,
});
const shapeBudget = (row) => row && ({
  ...row, lines: parse(row.lines) || [], revenue: parse(row.revenue) || null, quantities: parse(row.quantities) || {},
});

// The categories a line can be for: the P&L's own kinds, then the Expenses categories.
async function categoryOptions(ws) {
  const expense = (await Costs.categories(ws)).map((c) => ({ key: c.key, label: c.label, active: c.active, kind: "expense" }));
  return [...BR.SYSTEM_CATEGORIES.map((c) => ({ ...c, active: true, kind: "system" })), ...expense];
}

// ---- Templates ------------------------------------------------------------------------------------

async function templates(ws) {
  const rows = await db(TEMPLATES).where({ ownerAdminId: ws.key });
  const byProgramme = new Map(rows.map((r) => [r.programme, r]));
  return { templates: BR.TEMPLATE_PROGRAMMES.map((p) => shapeTemplate(byProgramme.get(p), p)), categories: await categoryOptions(ws), bases: BR.BASES };
}

async function saveTemplate(ws, programme, body = {}) {
  if (!BR.TEMPLATE_PROGRAMMES.includes(programme)) fail("Budgets can't be set for that programme.", 404);
  const known = (await categoryOptions(ws)).filter((c) => c.kind === "expense").map((c) => c.key);
  const lines = BR.cleanLines(body.lines || [], known);
  const revenue = BR.cleanRevenue(body.revenue);
  const row = { lines: JSON.stringify(lines), revenue: revenue ? JSON.stringify(revenue) : null, updatedBy: ws.userId, updatedAt: new Date() };
  const existing = await db(TEMPLATES).where({ ownerAdminId: ws.key, programme }).first("id");
  if (existing) await db(TEMPLATES).where({ id: existing.id }).update(row);
  else await db(TEMPLATES).insert({ id: crypto.randomUUID(), ownerAdminId: ws.key, programme, ...row, createdAt: new Date() });
  return shapeTemplate(await db(TEMPLATES).where({ ownerAdminId: ws.key, programme }).first(), programme);
}

// ---- A record -------------------------------------------------------------------------------------

// The record (in this workspace), its name and its programme. Refuses anything else.
async function recordOf(ws, type, id) {
  if (!BR.RECORD_TYPES[type]) fail("Budgets can't be set for that kind of record.", 404);
  let line;
  try {
    [line] = await Links.resolveLines({ role: "admin", ownerAdminId: ws.key, userId: ws.userId }, [{ linkType: type, linkId: id }]);
  } catch { fail("That record isn't in this workspace.", 404); }
  // The record's programme, from the P&L's cached lookups (a minute old at most).
  const { rec } = await PnlService.linesFor(ws, "earned");
  const where = rec.resolver.forLink(type, id);
  const programme = BR.RECORD_TYPES[type].programmes.includes(where.programme) ? where.programme : BR.RECORD_TYPES[type].programmes[0];
  return { type, id, label: line.linkLabel, programme };
}

// What can be counted from the record itself: learners, and days for things with dates.
async function autoQuantities(type, id) {
  const q = { learners: null, sessions: null, days: null };
  if (type === "bootcamp") {
    const b = await db("bootcamps").where({ id }).first("startDate", "endDate");
    q.days = BR.daysOf(b?.startDate, b?.endDate);
    const classIds = (await db("bootcamp_hubs").where({ bootcampId: id }).pluck("classIds")).flatMap((v) => parse(v) || []);
    if (classIds.length) {
      const row = await db("learner_hub_links").whereIn("classId", classIds).countDistinct({ n: "learnerId" }).first();
      q.learners = Number(row?.n || 0);
    }
  } else if (type === "general_event") {
    const e = await db("general_events").where({ id }).first("startDate", "endDate");
    q.days = BR.daysOf(e?.startDate, e?.endDate);
    const row = await db("general_event_registrations").where({ eventId: id }).where({ status: "registered" }).sum({ n: "partySize" }).first();
    q.learners = Number(row?.n || 0);
  } else if (type === "competition") {
    const c = await db("competitions").where({ id }).first("startDate", "endDate");
    q.days = BR.daysOf(c?.startDate, c?.endDate);
    const row = await db("competition_registrations").where({ competitionId: id }).whereNot({ status: "cancelled" }).sum({ n: "participantCount" }).first();
    q.learners = Number(row?.n || 0);
  } else if (type === "household") {
    q.learners = Number((await db("home_learning_households").where({ id }).first("childCount"))?.childCount ?? 0) || null;
  } else if (type === "club") {
    q.learners = Number((await db("club_memberships").where({ id }).first("childCount"))?.childCount ?? 0) || null;
  } else if (type === "hub") {
    const row = await db("learner_hub_links").where({ hubId: id, status: "active" }).countDistinct({ n: "learnerId" }).first();
    q.learners = Number(row?.n || 0);
  }
  return q;
}

// The record's actual lines (earned view) over the budget's period.
async function recordLines(ws, type, id, period) {
  const { lines } = await PnlService.linesFor(ws, "earned");
  const mine = lines.filter((l) => l.recordType === type && l.recordId === id);
  if (period !== "year") return mine;
  const t = today();
  return PR.linesIn(mine, `${t.slice(0, 4)}-01-01`, t);
}

function periodLabel(period) {
  return period === "year" ? `This year (${today().slice(0, 4)})` : "All time";
}

async function evaluate(ws, budget, settings) {
  const auto = await autoQuantities(budget.recordType, budget.recordId);
  const quantities = BR.quantitiesOf(auto, budget.quantities);
  const lines = await recordLines(ws, budget.recordType, budget.recordId, budget.period);
  const comparison = BR.compare(budget, quantities, lines, { alertPercent: settings.budgetAlertPercent });
  return { auto, quantities, comparison };
}

async function budgetFor(ws, type, id) {
  const record = await recordOf(ws, type, id);
  const settings = await Costs.settingsOf(ws);
  const row = shapeBudget(await db(BUDGETS).where({ ownerAdminId: ws.key, recordType: type, recordId: id }).first());
  const template = shapeTemplate(await db(TEMPLATES).where({ ownerAdminId: ws.key, programme: record.programme }).first(), record.programme);
  const auto = await autoQuantities(type, id);
  const out = {
    record, template, auto, categories: await categoryOptions(ws), bases: BR.BASES,
    defaultPeriod: BR.RECORD_TYPES[type].period, alertPercent: settings.budgetAlertPercent, budget: null,
  };
  if (!row) {
    // What a budget from the template would look like (not saved).
    const draft = { lines: template.lines, revenue: template.revenue, quantities: {}, period: BR.RECORD_TYPES[type].period };
    const lines = await recordLines(ws, type, id, draft.period);
    return { ...out, preview: BR.compare(draft, BR.quantitiesOf(auto, {}), lines, { alertPercent: settings.budgetAlertPercent }) };
  }
  const e = await evaluate(ws, row, settings);
  return { ...out, budget: { ...row, periodLabel: periodLabel(row.period), quantitiesUsed: e.quantities, comparison: e.comparison } };
}

async function saveBudget(ws, type, id, body = {}) {
  const record = await recordOf(ws, type, id);
  const known = (await categoryOptions(ws)).filter((c) => c.kind === "expense").map((c) => c.key);
  const lines = BR.cleanLines(body.lines || [], known);
  const revenue = BR.cleanRevenue(body.revenue);
  const quantities = {};
  for (const key of ["learners", "sessions", "days"]) {
    const v = body.quantities?.[key];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) fail(`Give the number of ${key} as 0 or more, or leave it blank.`);
    quantities[key] = n;
  }
  const period = BR.PERIODS.includes(body.period) ? body.period : BR.RECORD_TYPES[type].period;
  const row = {
    programme: record.programme, recordLabel: String(record.label || "").slice(0, 255), lines: JSON.stringify(lines),
    revenue: revenue ? JSON.stringify(revenue) : null, quantities: JSON.stringify(quantities), period,
    notes: String(body.notes || "").trim().slice(0, 2000) || null, updatedBy: ws.userId, updatedAt: new Date(),
  };
  const existing = await db(BUDGETS).where({ ownerAdminId: ws.key, recordType: type, recordId: id }).first("id");
  if (existing) await db(BUDGETS).where({ id: existing.id }).update(row);
  else await db(BUDGETS).insert({ id: crypto.randomUUID(), ownerAdminId: ws.key, recordType: type, recordId: id, ...row, createdAt: new Date() });
  await checkAlerts(ws, { only: { type, id } });
  return budgetFor(ws, type, id);
}

async function deleteBudget(ws, type, id) {
  await db(BUDGETS).where({ ownerAdminId: ws.key, recordType: type, recordId: id }).del();
  return { deleted: true };
}

// Every budget of the workspace against what happened, those over budget first.
async function overview(ws) {
  const settings = await Costs.settingsOf(ws);
  const rows = (await db(BUDGETS).where({ ownerAdminId: ws.key })).map(shapeBudget);
  const out = [];
  for (const b of rows) {
    const { quantities, comparison } = await evaluate(ws, b, settings);
    out.push({
      recordType: b.recordType, recordId: b.recordId, programme: b.programme, programmeLabel: PR.programmeLabel(b.programme), label: b.recordLabel,
      period: b.period, periodLabel: periodLabel(b.period), quantities, costs: comparison.costs, moneyIn: comparison.moneyIn, profit: comparison.profit,
      state: comparison.state, alert: comparison.alert, missing: comparison.missing, overLines: comparison.lines.filter((l) => l.state === "over").map((l) => l.label || l.category),
      updatedAt: b.updatedAt,
    });
  }
  const rank = (r) => (r.alert ? 0 : r.state === "over" ? 1 : r.missing.length ? 2 : 3);
  out.sort((a, b) => rank(a) - rank(b) || (b.costs.used || 0) - (a.costs.used || 0));
  return {
    alertPercent: settings.budgetAlertPercent,
    budgets: out,
    counts: { total: out.length, over: out.filter((r) => r.state === "over").length, alerts: out.filter((r) => r.alert).length },
    recordTypes: Object.entries(BR.RECORD_TYPES).map(([key, v]) => ({ key, label: v.label })),
  };
}

// Tells the admins once when a record goes over by Settings' percentage; forgets it when it's back
// under, so a later overrun is told again.
async function checkAlerts(ws, { only = null } = {}) {
  const settings = await Costs.settingsOf(ws);
  let q = db(BUDGETS).where({ ownerAdminId: ws.key });
  if (only) q = q.where({ recordType: only.type, recordId: only.id });
  let told = 0;
  for (const b of (await q).map(shapeBudget)) {
    const { comparison } = await evaluate(ws, b, settings);
    if (comparison.alert && !b.alertedAt) {
      const at = new Date();
      await db(BUDGETS).where({ id: b.id }).update({ alertedAt: at });
      await NotificationService._notify(ws.key, {
        type: "pnl_budget_over",
        title: `Over budget: ${b.recordLabel || "a record"}`,
        message: `Costs are ${PR.round2(comparison.costs.actual).toLocaleString("en-KE")} against a budget of ${PR.round2(comparison.costs.planned).toLocaleString("en-KE")} (${comparison.costs.used}%).`,
        ownerAdminId: ws.key,
        payload: { route: `/profit-loss/p/${b.programme}/r/${b.recordType}/${encodeURIComponent(b.recordId)}?period=all` },
        dedupeKey: `pnl_budget_over:${b.id}:${at.toISOString()}`,
      }).catch(() => {});
      told += 1;
    } else if (!comparison.alert && b.alertedAt) {
      await db(BUDGETS).where({ id: b.id }).update({ alertedAt: null });
    }
  }
  return told;
}

// billing:process — every workspace with budgets.
async function processAll() {
  let told = 0;
  for (const key of await db(BUDGETS).distinct("ownerAdminId").pluck("ownerAdminId")) {
    told += await checkAlerts(await workspaceFromKey(key));
  }
  return { told };
}

module.exports = { templates, saveTemplate, budgetFor, saveBudget, deleteBudget, overview, checkAlerts, processAll, autoQuantities };
