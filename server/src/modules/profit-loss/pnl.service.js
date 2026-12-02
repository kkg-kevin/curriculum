const db = require("../../config/db");
const R = require("./pnl.rules");
const { loadRecords, buildLines, sideFigures } = require("./pnl.sources");
const { workspaceOf, invoiceLinkTypes, resolveInvoiceLink } = require("./pnl.links");
const OR = require("./org-cost.rules");
const Costs = require("./pnl.costs");

// Finance → Profit & loss (2 Dec 2026). Every figure is worked out from the records (invoices,
// payments, claims, bookings, commissions, expenses) — nothing is stored. A workspace's records are
// loaded once a minute and shared by every tab, filter and view.

const { cache, CACHE_MS, forget: forgetKey } = require("./pnl.cache");

async function linesFor(ws, basis) {
  let hit = cache.get(ws.key);
  if (!hit || hit.at < Date.now() - CACHE_MS) {
    hit = { at: Date.now(), promise: loadRecords(ws), views: {} };
    cache.set(ws.key, hit);
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    hit.promise.catch(() => cache.delete(ws.key));
  }
  const rec = await hit.promise;
  if (!hit.views[basis]) hit.views[basis] = buildLines(rec, basis);
  return { rec, ...hit.views[basis] };
}

// A change made here (an invoice linked) shows at once.
const forget = (ws) => forgetKey(ws.key);

// The filters in the query: a named period or from / to, earned | cash, one hub.
function filtersOf(query = {}) {
  const today = R.kenyaDay(new Date());
  const valid = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  let { from, to } = valid(query.from) && valid(query.to) ? { from: query.from, to: query.to } : R.periodRange(query.period || "month", today);
  if (from > to) [from, to] = [to, from];
  return { from, to, basis: query.basis === "cash" ? "cash" : "earned", hubId: query.hubId || null, today, allTime: query.period === "all" && !(valid(query.from) && valid(query.to)) };
}

const forHub = (lines, hubId) => (hubId ? lines.filter((l) => l.hubId === hubId) : lines);

// Each programme's share of overheads (Profit & loss → Settings), and its profit after it.
function withOverheads(rows, split) {
  const share = OR.shareOverheads(rows, split);
  const out = rows.map((r) => {
    const part = share.shares[r.key] || 0;
    const profitAfter = R.round2(r.profit - part);
    return { ...r, overheadShare: part, profitAfterOverheads: profitAfter, marginAfterOverheads: R.marginOf(r.moneyIn, profitAfter) };
  });
  return { rows: out, overheads: { method: share.method, cost: share.cost, shared: share.shared, left: share.left } };
}

// Names on records and lines, for the screens.
function labelled(rec, row) {
  const { label, sub } = rec.resolver.labelOf(row.recordType, row.recordId);
  return { ...row, recordLabel: label, recordSub: sub };
}

const PnlService = {
  workspaceOf,
  // The workspace's lines in one view (budgets read them).
  linesFor,
  forget,

  // Every hub side by side (phase 3): money in, costs, profit — from the lines' hubs; lines naming
  // no hub (organisation-wide costs, families with no hub) on a row of their own.
  async hubs(req) {
    const ws = await workspaceOf(req);
    const f = filtersOf(req.query);
    const { lines } = await linesFor(ws, f.basis);
    const current = R.linesIn(lines, f.from, f.to);
    const hubs = await db("learning_hubs").whereIn("id", ws.hubIds.concat("-")).select("id", "name", "status", "isHomeLearning", "address", "code", "createdAt");
    const byId = new Map(hubs.map((h) => [h.id, h]));
    const townOf = (h) => { const a = typeof h?.address === "string" ? (() => { try { return JSON.parse(h.address); } catch { return null; } })() : h?.address; return a?.city || a?.county || null; };
    const rows = R.byHub(current).map((r) => {
      const h = r.hubId ? byId.get(r.hubId) : null;
      return { ...r, name: h?.name || (r.hubId ? "A hub no longer listed" : "No hub (organisation-wide)"), town: townOf(h), code: h?.code || null, status: h?.status || null, addedOn: h?.createdAt ? R.kenyaDay(h.createdAt) : null, removed: h?.status === "removed", homeLearning: !!h?.isHomeLearning };
    });
    return { filters: { from: f.from, to: f.to, basis: f.basis }, totals: R.totalsOf(current), hubs: rows };
  },

  // Twelve months per programme and for the whole organisation (phase 3): money in, costs, profit and
  // margin each month — the months up to the end of the period.
  async trends(req) {
    const ws = await workspaceOf(req);
    const f = filtersOf(req.query);
    const { lines: all } = await linesFor(ws, f.basis);
    const lines = forHub(all, f.hubId);
    const months = R.trendMonths(f.to);
    const window = lines.filter((l) => l.date >= `${months[0]}-01` && l.date <= f.to);
    const withMargin = (rows) => rows.map((m) => ({ ...m, margin: R.marginOf(m.moneyIn, m.profit) }));
    const programmes = R.PROGRAMMES.filter((p) => window.some((l) => l.programme === p.key)).map((p) => {
      const mine = window.filter((l) => l.programme === p.key);
      return { key: p.key, label: p.label, ...R.totalsOf(mine), months: withMargin(R.byMonth(mine, months)) };
    });
    return { filters: { from: f.from, to: f.to, basis: f.basis, hubId: f.hubId }, months, overall: { ...R.totalsOf(window), months: withMargin(R.byMonth(window, months)) }, programmes };
  },

  async summary(req) {
    const ws = await workspaceOf(req);
    await Costs.keepCurrent(ws);
    const f = filtersOf(req.query);
    const { rec, lines: all, otherCurrency } = await linesFor(ws, f.basis);
    const lines = forHub(all, f.hubId);
    const current = R.linesIn(lines, f.from, f.to);
    const prev = R.previousRange(f.from, f.to);
    const before = R.linesIn(lines, prev.from, prev.to);
    const months = R.trendMonths(f.to);
    const notLinked = current.filter((l) => l.programme === "unlinked");
    const hubs = await db("learning_hubs").whereIn("id", ws.hubIds.concat("-")).whereNot({ status: "removed" }).select("id", "name").orderBy("name");
    return {
      filters: { from: f.from, to: f.to, basis: f.basis, hubId: f.hubId },
      // "All time" has no period before it to compare with.
      previous: f.allTime ? null : { ...prev, ...R.totalsOf(before) },
      allTime: f.allTime,
      totals: R.totalsOf(current),
      costsByKind: R.costsByKind(current),
      ...(() => { const o = withOverheads(R.byProgramme(current), rec.overheadSplit); return { programmes: o.rows, overheads: o.overheads }; })(),
      months: R.byMonth(lines.filter((l) => l.date >= `${months[0]}-01` && l.date <= f.to), months),
      notLinked: { ...R.totalsOf(notLinked), lines: notLinked.length },
      ...sideFigures(rec),
      otherCurrency,
      hubs,
      programmeList: R.PROGRAMMES,
    };
  },

  // A programme's records (a bootcamp run, a hub, a family…), each with its own P&L.
  async programme(req, key) {
    if (!R.PROGRAMME_KEYS.includes(key)) throw Object.assign(new Error("No such programme"), { statusCode: 404 });
    const ws = await workspaceOf(req);
    const f = filtersOf(req.query);
    const { rec, lines } = await linesFor(ws, f.basis);
    const inPeriod = R.linesIn(forHub(lines, f.hubId), f.from, f.to);
    const current = inPeriod.filter((l) => l.programme === key);
    const shared = withOverheads(R.byProgramme(inPeriod), rec.overheadSplit);
    const mine = shared.rows.find((r) => r.key === key);
    return {
      overheadShare: mine?.overheadShare || 0,
      profitAfterOverheads: mine ? mine.profitAfterOverheads : null,
      overheads: shared.overheads,
      filters: { from: f.from, to: f.to, basis: f.basis, hubId: f.hubId },
      programme: { key, label: R.programmeLabel(key) },
      totals: R.totalsOf(current),
      costsByKind: R.costsByKind(current),
      records: R.byRecord(current).map((r) => labelled(rec, r)),
    };
  },

  // Every line behind a figure: a programme, one of its records (recordId "none" = not one record),
  // or everything. Newest first.
  async lines(req) {
    const ws = await workspaceOf(req);
    const f = filtersOf(req.query);
    const { rec, lines } = await linesFor(ws, f.basis);
    let out = R.linesIn(forHub(lines, f.hubId), f.from, f.to);
    const { programme, recordType, recordId, side, kind } = req.query;
    if (programme) out = out.filter((l) => l.programme === programme);
    if (recordType) out = out.filter((l) => l.recordType === recordType);
    if (recordId) out = out.filter((l) => (recordId === "none" ? !l.recordId : l.recordId === recordId));
    if (side) out = out.filter((l) => l.side === side);
    if (kind) out = out.filter((l) => l.kind === kind);
    out = [...out].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const record = recordType && recordId && recordId !== "none" ? rec.resolver.labelOf(recordType, recordId) : null;
    return {
      filters: { from: f.from, to: f.to, basis: f.basis, hubId: f.hubId },
      record: record ? { recordType, recordId, programme: out[0]?.programme || programme || null, ...record } : null,
      totals: R.totalsOf(out),
      costsByKind: R.costsByKind(out),
      lines: out.slice(0, 3000).map((l) => labelled(rec, l)),
      truncated: out.length > 3000,
    };
  },

  // One record's P&L for the card on its own page — all time, both views, and this year.
  async record(req, recordType, recordId) {
    const ws = await workspaceOf(req);
    const today = R.kenyaDay(new Date());
    const mine = (l) => l.recordType === recordType && l.recordId === recordId;
    const earned = (await linesFor(ws, "earned")).lines.filter(mine);
    const { rec, lines: cashAll } = await linesFor(ws, "cash");
    const cash = cashAll.filter(mine);
    const yearFrom = `${today.slice(0, 4)}-01-01`;
    return {
      recordType, recordId, ...rec.resolver.labelOf(recordType, recordId),
      programme: earned[0]?.programme || cash[0]?.programme || null,
      earned: { ...R.totalsOf(earned), costsByKind: R.costsByKind(earned), lines: earned.length },
      cash: R.totalsOf(cash),
      thisYear: R.totalsOf(R.linesIn(earned, yearFrom, today)),
    };
  },

  // A spreadsheet of the lines asked for.
  async csv(req) {
    const { lines } = await PnlService.lines(req);
    const esc = (v) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ["Date", "Money in / cost", "Kind", "Programme", "Record", "Reference", "Details", "Amount (KES)"];
    const rows = lines.map((l) => [
      l.date, l.side === "in" ? "Money in" : "Cost", R.KINDS[l.kind]?.label || l.kind, R.programmeLabel(l.programme),
      l.recordLabel || "", l.title || "", l.sub || "", (l.side === "in" ? 1 : -1) * Number(l.amount),
    ]);
    return [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  },

  invoiceLinkTypes,

  // What an invoice was for, set by hand (Billing → invoice). The invoice must be the workspace's.
  async setInvoiceLink(req, invoiceId, body) {
    const ws = await workspaceOf(req);
    const invoice = await db("billing_invoices").where({ id: invoiceId }).first("id", "hubId", "payerHubId");
    if (!invoice || !ws.hubIds.includes(invoice.hubId)) throw Object.assign(new Error("Invoice not found"), { statusCode: 404 });
    const link = await resolveInvoiceLink(ws, body || {});
    await db("billing_invoices").where({ id: invoiceId }).update({ ...link, updatedAt: new Date() });
    forget(ws);
    return link;
  },

  // For a new invoice (billing.service.js's createInvoice).
  async resolveForNewInvoice(req, body) {
    if (!body?.linkType) return { linkType: null, linkId: null, linkLabel: null };
    const ws = await workspaceOf(req);
    forget(ws);
    return resolveInvoiceLink(ws, body);
  },
};

module.exports = PnlService;
