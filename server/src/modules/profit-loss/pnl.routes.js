const express = require("express");
const asyncHandler = require("express-async-handler");
const { authorize } = require("../../shared/middleware/auth.middleware");
const PnlService = require("./pnl.service");
const Costs = require("./pnl.costs");
const Budgets = require("./pnl.budgets");
const Files = require("../expenses/expense.files");
const { workspaceOf } = require("./pnl.links");

// /api/profit-loss — Finance → Profit & loss (2 Dec 2026). Admins, and staff whose role grants
// "Profit & loss" (access.registry.js maps this prefix to the module). Never hubs, supervisors or
// educators. The figures only read; costs paid directly, regular costs and the P&L settings are
// changed here (phase 2, below). What an invoice was for is set through Billing
// (PUT /api/billing/:id/link), which needs Billing → Edit.
//
// Filters (query): period=month|last_month|quarter|last_quarter|year|last_year|12_months|all, or
// from / to (YYYY-MM-DD); basis=earned|cash; hubId.

const router = express.Router();
router.use(authorize("admin"));
const ok = (res, data) => res.json({ success: true, data });

router.get("/summary", asyncHandler(async (req, res) => ok(res, await PnlService.summary(req))));
router.get("/programmes/:key", asyncHandler(async (req, res) => ok(res, await PnlService.programme(req, req.params.key))));
router.get("/lines", asyncHandler(async (req, res) => ok(res, await PnlService.lines(req))));
router.get("/records/:type/:id", asyncHandler(async (req, res) => ok(res, await PnlService.record(req, req.params.type, req.params.id))));
router.get("/export.csv", asyncHandler(async (req, res) => {
  const csv = await PnlService.csv(req);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="profit-and-loss-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`﻿${csv}`);
}));

// ---- Phase 2: costs paid directly, costs that repeat, settings -------------------------------------
// Staff: View sees them; Create adds (and uploads proof); Edit changes, marks paid, stops a regular
// cost, saves Settings; Delete removes (access.registry.js maps each method).
const withWs = (fn) => asyncHandler(async (req, res) => ok(res, await fn(await workspaceOf(req), req)));

router.get("/link-types", withWs(async () => Costs.linkTypes()));
router.get("/settings", withWs(async (ws) => ({ ...(await Costs.settingsOf(ws)), categories: await Costs.categories(ws) })));
router.put("/settings", withWs(async (ws, req) => { await Costs.saveSettings(ws, req.body); return { ...(await Costs.settingsOf(ws)), categories: await Costs.categories(ws) }; }));

router.get("/costs", withWs(async (ws, req) => { await Costs.keepCurrent(ws); return Costs.listCosts(ws, req.query); }));
router.post("/costs", withWs((ws, req) => Costs.createCost(ws, req.body || {})));
// Proof — uploaded first, then attached when the cost is saved (kept in uploads/.expenses/).
router.post("/costs/files", Files.receiveFile, withWs((ws, req) => Costs.saveUpload(ws, req.file)));
router.get("/costs/files/:fileId", asyncHandler(async (req, res) => {
  const file = await Costs.fileFor(await workspaceOf(req), req.params.fileId);
  Files.sendStored(res, file, { download: req.query.download === "1" });
}));
router.get("/costs/:id", withWs((ws, req) => Costs.getCost(ws, req.params.id)));
router.put("/costs/:id", withWs((ws, req) => Costs.updateCost(ws, req.params.id, req.body || {})));
router.put("/costs/:id/paid", withWs((ws, req) => Costs.markPaid(ws, req.params.id, req.body || {})));
router.delete("/costs/:id", withWs((ws, req) => Costs.deleteCost(ws, req.params.id)));

router.get("/schedules", withWs(async (ws) => { await Costs.keepCurrent(ws); return Costs.listSchedules(ws); }));
router.post("/schedules", withWs((ws, req) => Costs.createSchedule(ws, req.body || {})));
router.put("/schedules/:id", withWs((ws, req) => Costs.updateSchedule(ws, req.params.id, req.body || {})));
router.put("/schedules/:id/stop", withWs((ws, req) => Costs.stopSchedule(ws, req.params.id)));
router.delete("/schedules/:id", withWs((ws, req) => Costs.deleteSchedule(ws, req.params.id)));

// ---- Phase 3: by hub, trends, budgets --------------------------------------------------------------
router.get("/hubs", asyncHandler(async (req, res) => ok(res, await PnlService.hubs(req))));
router.get("/trends", asyncHandler(async (req, res) => ok(res, await PnlService.trends(req))));
router.get("/templates", withWs((ws) => Budgets.templates(ws)));
router.put("/templates/:programme", withWs((ws, req) => Budgets.saveTemplate(ws, req.params.programme, req.body || {})));
router.get("/budgets", withWs((ws) => Budgets.overview(ws)));
router.get("/budgets/:type/:id", withWs((ws, req) => Budgets.budgetFor(ws, req.params.type, req.params.id)));
router.put("/budgets/:type/:id", withWs((ws, req) => Budgets.saveBudget(ws, req.params.type, req.params.id, req.body || {})));
router.delete("/budgets/:type/:id", withWs((ws, req) => Budgets.deleteBudget(ws, req.params.type, req.params.id)));

module.exports = router;
