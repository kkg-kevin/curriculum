const crypto = require("crypto");
const db = require("../../config/db");
const Links = require("../expenses/expense.links");
const ExpenseModel = require("../expenses/expense.model");
const ExpenseRules = require("../expenses/expense.rules");
const Files = require("../expenses/expense.files");
const R = require("./org-cost.rules");
const PR = require("./pnl.rules");
const { forget } = require("./pnl.cache");

// Profit & loss, phase 2 (2 Dec 2026): costs the organisation pays directly, costs that repeat, and
// the P&L settings (where each expense category counts, how overheads are shared). Rows are keyed by
// the workspace's organisation key (ws.key). Changes forget the P&L's cached figures.

const COSTS = "org_costs";
const FILES = "org_cost_files";
const SCHEDULES = "org_cost_schedules";
const SETTINGS = "pnl_settings";

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const today = () => PR.kenyaDay(new Date());
const parse = (v) => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
const day = (v) => (v ? (v instanceof Date ? PR.kenyaDay(v) : String(v).slice(0, 10)) : null);
const text = (v, max) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const linkCtx = (ws) => ({ role: "admin", ownerAdminId: ws.key, userId: ws.userId });

const shapeCost = (c) => c && ({
  ...c, amount: Number(c.amount), spentOn: day(c.spentOn), paidOn: day(c.paidOn), occurrenceDate: day(c.occurrenceDate),
});
const shapeSchedule = (s) => s && ({
  ...s, amount: Number(s.amount), startOn: day(s.startOn), endOn: day(s.endOn), markPaid: !!s.markPaid, active: !!s.active,
  skippedDates: parse(s.skippedDates) || [],
});

async function actorName(userId) {
  const u = userId ? await db("users").where({ id: userId }).first("name", "email") : null;
  return u?.name || u?.email || "Someone";
}

// ---- Settings -------------------------------------------------------------------------------------

async function settingsOf(ws) {
  const row = await db(SETTINGS).where({ ownerAdminId: ws.key }).first();
  return {
    categoryProgrammes: parse(row?.categoryProgrammes) || {},
    overheadSplit: R.cleanSplit(parse(row?.overheadSplit)),
    budgetAlertPercent: row ? Number(row.budgetAlertPercent ?? 10) : 10,
  };
}

// The expense categories (Expenses → Settings — one list for claims and costs paid directly), each
// with where it counts by default.
async function categories(ws) {
  const { categories: list } = ExpenseRules.settingsOf(await ExpenseModel.settingsRow(ws.key));
  const { categoryProgrammes } = await settingsOf(ws);
  return list.map((c) => ({ ...c, programme: categoryProgrammes[c.key] || null }));
}

async function saveSettings(ws, body = {}) {
  const current = await settingsOf(ws);
  const next = { ...current };
  if (body.categoryProgrammes) {
    const known = new Set((await categories(ws)).map((c) => c.key));
    const map = {};
    for (const [key, programme] of Object.entries(body.categoryProgrammes)) {
      if (!known.has(key)) fail("One of the categories is no longer in the list. Reload and try again.");
      if (!programme) continue;
      if (!R.PLACEABLE.includes(programme)) fail("Choose a programme from the list.");
      map[key] = programme;
    }
    next.categoryProgrammes = map;
  }
  if (body.overheadSplit) {
    const split = R.cleanSplit(body.overheadSplit);
    const problem = R.splitProblem(split);
    if (problem) fail(problem);
    next.overheadSplit = split;
  }
  if (body.budgetAlertPercent !== undefined) {
    const v = Number(body.budgetAlertPercent);
    if (!Number.isFinite(v) || v < 0 || v > 500) fail("Give the over-budget warning as a percentage from 0 to 500 (0 = never).");
    next.budgetAlertPercent = Math.round(v);
  }
  const row = { categoryProgrammes: JSON.stringify(next.categoryProgrammes), overheadSplit: JSON.stringify(next.overheadSplit), budgetAlertPercent: next.budgetAlertPercent, updatedAt: new Date() };
  const existing = await db(SETTINGS).where({ ownerAdminId: ws.key }).first("id");
  if (existing) await db(SETTINGS).where({ id: existing.id }).update(row);
  else await db(SETTINGS).insert({ id: crypto.randomUUID(), ownerAdminId: ws.key, ...row, createdAt: new Date() });
  forget(ws.key);
  return settingsOf(ws);
}

// ---- What a cost was for ---------------------------------------------------------------------------

const linkTypes = () => Links.typesFor({ role: "admin" });

// A record (checked against the workspace and named), else a whole programme, else nothing — then
// its category's default applies.
async function placement(ws, input) {
  if (input.linkType) {
    if (input.linkType !== Links.GENERAL && !Links.TYPE_KEYS.includes(input.linkType)) fail("Choose what the cost was for from the list.");
    let line;
    try {
      [line] = await Links.resolveLines(linkCtx(ws), [{ linkType: input.linkType, linkId: input.linkType === Links.GENERAL ? null : input.linkId }]);
    } catch (err) {
      err.message = String(err.message).replace("you can't claim for", "outside this workspace").replace(/expense/g, "cost");
      throw err;
    }
    return { linkType: line.linkType, linkId: line.linkId || null, linkLabel: line.linkLabel || null, programme: null };
  }
  return { linkType: null, linkId: null, linkLabel: null, programme: input.programme && R.PLACEABLE.includes(input.programme) ? input.programme : null };
}

async function cleanCost(ws, body, { schedule = false } = {}) {
  const input = {
    title: text(body.title, 200), category: text(body.category, 60), vendor: text(body.vendor, 200),
    amount: PR.round2(body.amount), notes: text(body.notes, 2000), programme: body.programme || null,
    linkType: body.linkType || null, linkId: body.linkId || null, paymentMethod: body.paymentMethod || null,
  };
  if (schedule) Object.assign(input, { frequency: body.frequency, startOn: body.startOn, endOn: body.endOn || null, markPaid: body.markPaid !== false });
  else Object.assign(input, { spentOn: body.spentOn, status: body.status === "to_pay" ? "to_pay" : "paid", paidOn: body.status === "to_pay" ? null : body.paidOn || body.spentOn, paymentReference: text(body.paymentReference, 120) });
  const problem = R.costProblem(input, { schedule });
  if (problem) fail(problem);
  if (!schedule && input.paidOn && input.paidOn > today()) fail("The day it was paid can't be in the future.");
  return { ...input, ...(await placement(ws, input)) };
}

// ---- Costs paid directly -------------------------------------------------------------------------

async function nextNumber(ws) {
  const row = await db(COSTS).where({ ownerAdminId: ws.key }).whereNotNull("number").count({ n: "*" }).first();
  return `COST-${String(Number(row?.n || 0) + 1).padStart(4, "0")}`;
}

async function loadCost(ws, id) {
  const cost = await db(COSTS).where({ id, ownerAdminId: ws.key }).first();
  if (!cost) fail("That cost isn't here any more.", 404);
  return cost;
}

async function filesOf(costIds) {
  if (!costIds.length) return new Map();
  const rows = await db(FILES).whereIn("costId", costIds).select("id", "costId", "filename", "mimeType", "size", "createdAt");
  const out = new Map();
  for (const f of rows) (out.get(f.costId) || out.set(f.costId, []).get(f.costId)).push(f);
  return out;
}

// Proof uploaded first, then attached when the cost is saved: only this person's, not yet on a cost.
async function attachFiles(ws, costId, fileIds = []) {
  const ids = [...new Set((fileIds || []).filter(Boolean))].slice(0, 10);
  if (!ids.length) return;
  await db(FILES).whereIn("id", ids).where({ ownerAdminId: ws.key }).whereNull("costId").update({ costId });
}

async function listCosts(ws, query = {}) {
  let q = db(COSTS).where({ ownerAdminId: ws.key });
  if (query.from) q = q.where("spentOn", ">=", query.from);
  if (query.to) q = q.where("spentOn", "<=", query.to);
  if (query.status === "to_pay" || query.status === "paid") q = q.where({ status: query.status });
  if (query.scheduleId) q = q.where({ scheduleId: query.scheduleId });
  let rows = (await q.orderBy("spentOn", "desc").orderBy("createdAt", "desc").limit(2000)).map(shapeCost);
  const words = String(query.q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) rows = rows.filter((c) => words.every((w) => `${c.number} ${c.title} ${c.vendor || ""} ${c.linkLabel || ""} ${c.notes || ""}`.toLowerCase().includes(w)));
  const files = await filesOf(rows.map((c) => c.id));
  const schedules = new Map((await db(SCHEDULES).whereIn("id", [...new Set(rows.map((c) => c.scheduleId).filter(Boolean))].concat("-")).select("id", "title", "frequency")).map((s) => [s.id, s]));
  return {
    costs: rows.map((c) => ({ ...c, files: files.get(c.id) || [], schedule: c.scheduleId ? schedules.get(c.scheduleId) || null : null })),
    totals: {
      count: rows.length,
      paid: PR.round2(rows.filter((c) => c.status === "paid").reduce((s, c) => s + c.amount, 0)),
      toPay: PR.round2(rows.filter((c) => c.status === "to_pay").reduce((s, c) => s + c.amount, 0)),
    },
  };
}

async function getCost(ws, id) {
  const cost = shapeCost(await loadCost(ws, id));
  const files = (await filesOf([id])).get(id) || [];
  const schedule = cost.scheduleId ? shapeSchedule(await db(SCHEDULES).where({ id: cost.scheduleId }).first()) : null;
  return { ...cost, files, schedule };
}

async function createCost(ws, body) {
  const input = await cleanCost(ws, body);
  const id = crypto.randomUUID();
  const now = new Date();
  await db(COSTS).insert({
    id, ownerAdminId: ws.key, number: await nextNumber(ws), currency: "KES",
    title: input.title, category: input.category, vendor: input.vendor, amount: input.amount, spentOn: input.spentOn,
    status: input.status, paidOn: input.paidOn, paymentMethod: input.paymentMethod, paymentReference: input.paymentReference,
    programme: input.programme, linkType: input.linkType, linkId: input.linkId, linkLabel: input.linkLabel, notes: input.notes,
    createdBy: ws.userId, createdByName: await actorName(ws.userId), createdAt: now, updatedAt: now,
  });
  await attachFiles(ws, id, body.fileIds);
  forget(ws.key);
  return getCost(ws, id);
}

async function updateCost(ws, id, body) {
  await loadCost(ws, id);
  const input = await cleanCost(ws, body);
  await db(COSTS).where({ id }).update({
    title: input.title, category: input.category, vendor: input.vendor, amount: input.amount, spentOn: input.spentOn,
    status: input.status, paidOn: input.paidOn, paymentMethod: input.paymentMethod, paymentReference: input.paymentReference,
    programme: input.programme, linkType: input.linkType, linkId: input.linkId, linkLabel: input.linkLabel, notes: input.notes,
    updatedAt: new Date(),
  });
  await attachFiles(ws, id, body.fileIds);
  // Proof taken off the cost.
  if (Array.isArray(body.removeFileIds) && body.removeFileIds.length) {
    const gone = await db(FILES).whereIn("id", body.removeFileIds).where({ costId: id });
    await db(FILES).whereIn("id", gone.map((f) => f.id)).del();
    gone.forEach((f) => Files.removeStored(f.storedName));
  }
  forget(ws.key);
  return getCost(ws, id);
}

async function markPaid(ws, id, body = {}) {
  const cost = await loadCost(ws, id);
  const paidOn = body.paidOn || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn > today()) fail("Give the day it was paid (not in the future).");
  if (body.paymentMethod && !R.PAYMENT_METHODS.includes(body.paymentMethod)) fail("Choose how it was paid.");
  await db(COSTS).where({ id: cost.id }).update({
    status: "paid", paidOn, paymentMethod: body.paymentMethod || cost.paymentMethod, paymentReference: text(body.paymentReference, 120) || cost.paymentReference, updatedAt: new Date(),
  });
  forget(ws.key);
  return getCost(ws, id);
}

// A cost made by a regular schedule is remembered as skipped, so it isn't made again.
async function deleteCost(ws, id) {
  const cost = await loadCost(ws, id);
  if (cost.scheduleId && cost.occurrenceDate) {
    const schedule = await db(SCHEDULES).where({ id: cost.scheduleId }).first();
    if (schedule) {
      const skipped = new Set(parse(schedule.skippedDates) || []);
      skipped.add(day(cost.occurrenceDate));
      await db(SCHEDULES).where({ id: schedule.id }).update({ skippedDates: JSON.stringify([...skipped].sort()), updatedAt: new Date() });
    }
  }
  const files = await db(FILES).where({ costId: id });
  await db(FILES).where({ costId: id }).del();
  files.forEach((f) => Files.removeStored(f.storedName));
  await db(COSTS).where({ id }).del();
  forget(ws.key);
  return { id, deleted: true };
}

async function saveUpload(ws, file) {
  if (!file) fail("Choose a photo or a PDF.");
  const id = crypto.randomUUID();
  await db(FILES).insert({ id, ownerAdminId: ws.key, costId: null, storedName: file.filename, filename: String(file.originalname || "proof").slice(0, 255), mimeType: file.mimetype, size: file.size, uploadedBy: ws.userId, createdAt: new Date() });
  // Uploads never saved on a cost (a form closed), older than a day.
  const stray = await db(FILES).where({ uploadedBy: ws.userId }).whereNull("costId").where("createdAt", "<", new Date(Date.now() - 24 * 3600e3));
  if (stray.length) {
    await db(FILES).whereIn("id", stray.map((f) => f.id)).del();
    stray.forEach((f) => Files.removeStored(f.storedName));
  }
  return { id, filename: file.originalname, mimeType: file.mimetype, size: file.size };
}

async function fileFor(ws, fileId) {
  const file = await db(FILES).where({ id: fileId, ownerAdminId: ws.key }).first();
  if (!file) fail("That file isn't here.", 404);
  return file;
}

// ---- Costs that repeat --------------------------------------------------------------------------

// Makes every cost a schedule has fallen due for, up to today. Safe to repeat: one cost per
// schedule per date (UNIQUE), and dates deleted by hand are skipped.
async function generateFor(schedule, upTo = today()) {
  const s = shapeSchedule(schedule);
  if (!s.active) return 0;
  const due = R.dueDates(s, upTo);
  if (!due.length) return 0;
  const made = new Set((await db(COSTS).where({ scheduleId: s.id }).pluck("occurrenceDate")).map(day));
  const missing = due.filter((d) => !made.has(d));
  let count = 0;
  for (const date of missing) {
    const now = new Date();
    const n = await db(COSTS).where({ ownerAdminId: s.ownerAdminId }).whereNotNull("number").count({ n: "*" }).first();
    try {
      await db(COSTS).insert({
      id: crypto.randomUUID(), ownerAdminId: s.ownerAdminId, number: `COST-${String(Number(n?.n || 0) + 1).padStart(4, "0")}`, currency: s.currency || "KES",
      title: s.title, category: s.category, vendor: s.vendor, amount: s.amount, spentOn: date,
      status: s.markPaid ? "paid" : "to_pay", paidOn: s.markPaid ? date : null, paymentMethod: s.paymentMethod,
      programme: s.programme, linkType: s.linkType, linkId: s.linkId, linkLabel: s.linkLabel, notes: null,
      scheduleId: s.id, occurrenceDate: date, createdBy: s.createdBy, createdByName: "Regular cost", createdAt: now, updatedAt: now,
      });
      count += 1;
    } catch (err) {
      // Made at the same moment by another run (UNIQUE scheduleId + occurrenceDate): nothing to do.
      if (err.code !== "ER_DUP_ENTRY") throw err;
    }
  }
  if (count) forget(s.ownerAdminId);
  return count;
}

const lastRun = new Map();
// Pages keep their workspace's regular costs made, at most every 5 minutes (billing:process does
// every workspace hourly).
async function keepCurrent(ws, { force = false } = {}) {
  const at = lastRun.get(ws.key) || 0;
  if (!force && at > Date.now() - 5 * 60 * 1000) return 0;
  lastRun.set(ws.key, Date.now());
  let made = 0;
  for (const s of await db(SCHEDULES).where({ ownerAdminId: ws.key, active: true })) made += await generateFor(s);
  return made;
}

async function processAll() {
  let made = 0;
  for (const s of await db(SCHEDULES).where({ active: true })) made += await generateFor(s);
  return { made };
}

async function loadSchedule(ws, id) {
  const s = await db(SCHEDULES).where({ id, ownerAdminId: ws.key }).first();
  if (!s) fail("That regular cost isn't here any more.", 404);
  return s;
}

async function listSchedules(ws) {
  const rows = (await db(SCHEDULES).where({ ownerAdminId: ws.key }).orderBy("active", "desc").orderBy("title")).map(shapeSchedule);
  const counts = rows.length ? await db(COSTS).whereIn("scheduleId", rows.map((s) => s.id)).groupBy("scheduleId").select("scheduleId").count({ n: "*" }).sum({ total: "amount" }).max({ last: "spentOn" }) : [];
  const byId = new Map(counts.map((c) => [c.scheduleId, c]));
  const t = today();
  return rows.map((s) => ({
    ...s,
    made: Number(byId.get(s.id)?.n || 0), madeTotal: PR.round2(byId.get(s.id)?.total || 0), lastOn: day(byId.get(s.id)?.last),
    nextOn: s.active ? R.nextDate(s, t) : null, frequencyLabel: R.FREQUENCIES[s.frequency]?.label,
  }));
}

async function createSchedule(ws, body) {
  const input = await cleanCost(ws, body, { schedule: true });
  const id = crypto.randomUUID();
  const now = new Date();
  await db(SCHEDULES).insert({
    id, ownerAdminId: ws.key, currency: "KES", title: input.title, category: input.category, vendor: input.vendor, amount: input.amount,
    frequency: input.frequency, startOn: input.startOn, endOn: input.endOn, markPaid: input.markPaid, paymentMethod: input.paymentMethod,
    programme: input.programme, linkType: input.linkType, linkId: input.linkId, linkLabel: input.linkLabel, notes: input.notes,
    skippedDates: JSON.stringify([]), active: true, createdBy: ws.userId, createdAt: now, updatedAt: now,
  });
  const made = await generateFor(await db(SCHEDULES).where({ id }).first());
  forget(ws.key);
  return { ...(await listSchedules(ws)).find((s) => s.id === id), madeNow: made };
}

// A change applies to the costs made from now on; costs already made stay as they are (change
// them one by one).
async function updateSchedule(ws, id, body) {
  await loadSchedule(ws, id);
  const input = await cleanCost(ws, body, { schedule: true });
  await db(SCHEDULES).where({ id }).update({
    title: input.title, category: input.category, vendor: input.vendor, amount: input.amount, frequency: input.frequency,
    startOn: input.startOn, endOn: input.endOn, markPaid: input.markPaid, paymentMethod: input.paymentMethod,
    programme: input.programme, linkType: input.linkType, linkId: input.linkId, linkLabel: input.linkLabel, notes: input.notes,
    active: body.active === false ? false : true, updatedAt: new Date(),
  });
  const made = await generateFor(await db(SCHEDULES).where({ id }).first());
  forget(ws.key);
  return { ...(await listSchedules(ws)).find((s) => s.id === id), madeNow: made };
}

// Stopping ends it today: nothing more is made; costs already made stay.
async function stopSchedule(ws, id) {
  const s = shapeSchedule(await loadSchedule(ws, id));
  await db(SCHEDULES).where({ id }).update({ active: false, endOn: s.endOn && s.endOn < today() ? s.endOn : today(), updatedAt: new Date() });
  forget(ws.key);
  return (await listSchedules(ws)).find((x) => x.id === id);
}

// Deleting removes the regular cost; costs it already made stay (delete those one by one).
async function deleteSchedule(ws, id) {
  await loadSchedule(ws, id);
  await db(SCHEDULES).where({ id }).del();
  forget(ws.key);
  return { id, deleted: true };
}

module.exports = {
  settingsOf, categories, saveSettings, linkTypes,
  listCosts, getCost, createCost, updateCost, markPaid, deleteCost, saveUpload, fileFor,
  listSchedules, createSchedule, updateSchedule, stopSchedule, deleteSchedule, generateFor, keepCurrent, processAll,
};
