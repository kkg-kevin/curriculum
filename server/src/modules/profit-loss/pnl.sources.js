const db = require("../../config/db");
const R = require("./pnl.rules");
const { createResolver } = require("./pnl.attribution");
const OR = require("./org-cost.rules");

const parse = (v) => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);

// Where every figure of the P&L comes from — one loader per source, each turning records into LINES
// (pnl.rules.js). Two views: "earned" (invoices when issued, costs when incurred / approved) and
// "cash" (money when it moved).
//
//   money in   invoices of the workspace's hubs (not drafts, cancelled or void; credits invoices are
//              money held for families, not income) · cash: every payment that brought money in
//              (family credits, affiliate credit and hub credit bring none) — credits bought count
//              here as "Family credits bought" · refunds of mentor sessions given back (money, and
//              in the earned view credits put back) as negative money in
//   costs      teaching pay (educator claims, approved; "bookings" claims are counted as mentor pay
//              instead) · mentor pay and partner hubs' share of sessions held or not joined ·
//              affiliate commissions · expense claims (approved lines, on the day spent)
// Also: claims still waiting for approval, and credits families hold — beside the P&L, never in it.

const day = R.kenyaDay;
const money = (v) => R.round2(v);
const EXPENSE_COUNTED = ["approved", "partially_paid", "paid"];
const BOOKING_HELD = ["completed", "no_show"];

// Rows whose `column` is one of `ids`, a slice at a time, with an extra filter.
async function chunked(table, column, ids, modify) {
  const list = [...new Set((ids || []).filter(Boolean))];
  const out = [];
  for (let i = 0; i < list.length; i += 1000) {
    const q = db(table).whereIn(column, list.slice(i, i + 1000));
    if (modify) modify(q);
    out.push(...(await q));
  }
  return out;
}

const TYPE_WORDS = {
  hub_subscription: "Hub invoice", learner_term: "Learner term", course_module: "Course module", bootcamp: "Bootcamp",
  hub_usage: "Hub usage", home_learning: "Home Learning", tech_club: "Tech Club", store_order: "Store order",
  pathway: "Pathway", pathway_subscription: "Pathway plan", mentor_booking: "Mentor session", competition: "Competition", credits: "Family credits",
};

// Everything both views need, loaded once.
async function loadRecords(ws) {
  const owners = ws.ownerKeys;
  const invoices = await chunked("billing_invoices", "hubId", ws.hubIds);
  const invoiceIds = invoices.map((i) => i.id);
  const [payments, claims, bookings, commissions, expenseClaims, creditRefunds, wallets, orgCosts, settingsRow] = await Promise.all([
    chunked("billing_payments", "invoiceId", invoiceIds),
    db("teacher_claims").whereIn("ownerAdminId", owners).select("id", "teacherId", "classId", "courseId", "hubId", "claimNumber", "teacherName", "courseName", "moduleName", "moduleNumber", "className", "hubName", "type", "status", "amount", "currency", "adminDecidedAt", "paidAt", "updatedAt", "createdAt"),
    db("mentor_bookings").whereIn("ownerAdminId", owners).where((q) => q.whereIn("status", BOOKING_HELD).orWhereNotNull("refundStatus"))
      .select("id", "teacherId", "hubId", "hubName", "date", "status", "invoiceId", "educatorPay", "hubShare", "deskFeeOwner", "refundStatus", "refundAmount", "refundedAt", "claimId", "settlementId", "courseName", "sessionTitle", "learnerId"),
    db("affiliate_commissions").whereIn("ownerAdminId", owners).whereNot("status", "cancelled").select("id", "affiliateId", "invoiceId", "invoiceNumber", "amount", "currency", "status", "payoutId", "kind", "createdAt"),
    db("expense_claims").whereIn("ownerAdminId", owners).select("id", "number", "title", "claimantName", "hubId", "status", "approvedAmount", "totalAmount", "currency", "paidAt", "adminDecidedAt", "supervisorDecidedAt"),
    db("family_credit_entries").whereIn("ownerAdminId", owners).where({ kind: "refund" }).where("uniqueKey", "like", "refund:%").select("id", "amount", "bookingId", "createdAt"),
    db("family_credit_wallets").whereIn("ownerAdminId", owners).select("balance"),
    db("org_costs").whereIn("ownerAdminId", owners),
    db("pnl_settings").whereIn("ownerAdminId", owners).first(),
  ]);
  const countedClaimIds = expenseClaims.filter((c) => EXPENSE_COUNTED.includes(c.status)).map((c) => c.id);
  const [expenseItems, expensePayments, payouts, settlements, bookingClaims, affiliates] = await Promise.all([
    chunked("expense_items", "claimId", countedClaimIds, (q) => q.whereNot("status", "rejected")),
    chunked("expense_payments", "claimId", countedClaimIds),
    chunked("affiliate_payouts", "id", commissions.map((c) => c.payoutId)),
    chunked("hub_settlements", "id", bookings.map((b) => b.settlementId)),
    chunked("teacher_claims", "id", bookings.map((b) => b.claimId)),
    chunked("affiliates", "id", commissions.map((c) => c.affiliateId)),
  ]);
  // Commissions may come from an invoice outside the hubs list (should never happen, but kept safe).
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  const extraInvoiceIds = commissions.map((c) => c.invoiceId).filter((id) => id && !invoiceById.has(id));
  for (const inv of await chunked("billing_invoices", "id", extraInvoiceIds)) invoiceById.set(inv.id, inv);

  const resolver = await createResolver(ws, {
    invoiceIds: [...invoiceById.keys()],
    bootcampInvoiceIds: [...invoiceById.values()].filter((i) => i.invoiceType === "bootcamp").map((i) => i.id),
    classIds: claims.map((c) => c.classId),
    teacherIds: claims.map((c) => c.teacherId),
  });
  return {
    invoices, invoiceById, payments, claims, bookings, commissions, expenseClaims, expenseItems, expensePayments,
    creditRefunds, wallets, payouts, settlements, bookingClaims, affiliates, resolver, orgCosts,
    categoryProgrammes: parse(settingsRow?.categoryProgrammes) || {},
    overheadSplit: OR.cleanSplit(parse(settingsRow?.overheadSplit)),
  };
}

function lineOf(base, where) {
  return {
    side: base.side, kind: base.kind, amount: money(base.amount), date: base.date,
    programme: where.programme, recordType: where.recordType || null, recordId: where.recordId || null, hubId: where.hubId || null,
    title: base.title, sub: base.sub || null, source: base.source, category: base.category || null,
  };
}

// Every line of one view. `otherCurrency` counts invoices / costs not in KES (left out, never converted).
function buildLines(rec, basis) {
  const { resolver } = rec;
  const lines = [];
  const otherCurrency = { invoices: 0, costs: 0 };
  const isKes = (c) => !c || c === "KES";

  // ---- Money in -------------------------------------------------------------------------------
  if (basis === "earned") {
    for (const inv of rec.invoices) {
      if (!R.isCountedInvoice(inv)) continue;
      if (!isKes(inv.currency)) { otherCurrency.invoices += 1; continue; }
      lines.push(lineOf({
        side: "in", kind: "invoices", amount: inv.total, date: day(inv.issuedAt || inv.createdAt),
        title: inv.invoiceNumber, sub: TYPE_WORDS[inv.invoiceType] || inv.invoiceType, source: { type: "invoice", id: inv.id },
      }, resolver.forInvoice(inv)));
    }
    // Credits put back for a cancelled mentor session: the session's income goes with them.
    for (const e of rec.creditRefunds) {
      const b = resolver.bookingById.get(e.bookingId);
      lines.push(lineOf({
        side: "in", kind: "refunds", amount: -Math.abs(Number(e.amount)), date: day(e.createdAt),
        title: "Credits given back", sub: "Mentor session cancelled", source: { type: "mentor_booking", id: e.bookingId },
      }, resolver.mentorRecord(b || {})));
    }
  } else {
    for (const p of rec.payments) {
      if (!R.isCashPayment(p) || !isKes(p.currency)) continue;
      const inv = rec.invoiceById.get(p.invoiceId);
      if (!inv) continue;
      const where = inv.invoiceType === "credits" ? { programme: "credits", recordType: null, recordId: null, hubId: inv.hubId } : resolver.forInvoice(inv);
      lines.push(lineOf({
        side: "in", kind: "payments", amount: p.amount, date: day(p.paymentDate || p.paidAt || p.createdAt),
        title: p.receiptNumber || inv.invoiceNumber, sub: `${TYPE_WORDS[inv.invoiceType] || inv.invoiceType} · ${inv.invoiceNumber}`, source: { type: "invoice", id: inv.id },
      }, where));
    }
  }
  // Money given back for a mentor session (both views).
  for (const b of rec.bookings) {
    if (b.refundStatus !== "refunded" || !(Number(b.refundAmount) > 0)) continue;
    lines.push(lineOf({
      side: "in", kind: "refunds", amount: -Number(b.refundAmount), date: day(b.refundedAt),
      title: "Refund", sub: [b.courseName, b.sessionTitle].filter(Boolean).join(" · ") || "Mentor session", source: { type: "mentor_booking", id: b.id },
    }, resolver.mentorRecord(b)));
  }

  // ---- Teaching pay -------------------------------------------------------------------------------
  for (const c of rec.claims) {
    if (c.type === "bookings" || !["approved", "paid"].includes(c.status)) continue;
    if (!isKes(c.currency)) { otherCurrency.costs += 1; continue; }
    const date = basis === "earned" ? day(c.adminDecidedAt || c.paidAt || c.updatedAt) : c.status === "paid" ? day(c.paidAt) : null;
    if (!date) continue;
    lines.push(lineOf({
      side: "out", kind: "teaching", amount: c.amount, date,
      title: c.claimNumber || "Educator claim", sub: [c.teacherName, c.courseName, require("../claims/claim.rules").moduleLabel(c), c.className].filter(Boolean).join(" · "), source: { type: "teacher_claim", id: c.id },
    }, resolver.forClass(c.classId, c.hubId)));
  }

  // ---- Mentor pay and partner hubs' share ------------------------------------------------------
  const bookingClaimById = new Map(rec.bookingClaims.map((c) => [c.id, c]));
  const settlementById = new Map(rec.settlements.map((s) => [s.id, s]));
  for (const b of rec.bookings) {
    if (!BOOKING_HELD.includes(b.status)) continue;
    const where = resolver.mentorRecord(b);
    const sub = [resolver.teacherName(b.teacherId), b.courseName].filter(Boolean).join(" · ");
    if (Number(b.educatorPay) > 0) {
      const claim = bookingClaimById.get(b.claimId);
      const date = basis === "earned" ? day(b.date) : claim?.status === "paid" ? day(claim.paidAt) : null;
      if (date) lines.push(lineOf({ side: "out", kind: "mentor_pay", amount: b.educatorPay, date, title: "Mentor pay", sub, source: { type: "mentor_booking", id: b.id } }, where));
    }
    if (Number(b.hubShare) > 0 && b.refundStatus !== "refunded") {
      const s = settlementById.get(b.settlementId);
      // A share settled by crediting the hub's own invoice moved no money (that invoice's payment is
      // left out of money in, too).
      const date = basis === "earned" ? day(b.date) : s && !s.offsetInvoiceId ? day(s.createdAt) : null;
      if (date) lines.push(lineOf({ side: "out", kind: "hub_shares", amount: b.hubShare, date, title: `Desk fee share · ${b.hubName || "partner hub"}`, sub, source: { type: "mentor_booking", id: b.id } }, where));
    }
  }

  // ---- Affiliate commissions ---------------------------------------------------------------------
  const payoutById = new Map(rec.payouts.map((p) => [p.id, p]));
  const affiliateById = new Map(rec.affiliates.map((a) => [a.id, a]));
  for (const c of rec.commissions) {
    if (!isKes(c.currency)) { otherCurrency.costs += 1; continue; }
    const payout = payoutById.get(c.payoutId);
    // Paid as a credit on the affiliate's own invoice: no money moved.
    const date = basis === "earned" ? day(c.createdAt) : payout?.status === "paid" && !payout.creditInvoiceId ? day(payout.decidedAt || payout.updatedAt) : null;
    if (!date) continue;
    const inv = rec.invoiceById.get(c.invoiceId);
    lines.push(lineOf({
      side: "out", kind: "commissions", amount: c.amount, date,
      title: c.kind === "team" ? "Team share" : "Commission", sub: [affiliateById.get(c.affiliateId)?.name, c.invoiceNumber].filter(Boolean).join(" · "), source: { type: "commission", id: c.id },
    }, inv ? resolver.forInvoice(inv) : { programme: "unlinked" }));
  }

  // ---- Expense claims -----------------------------------------------------------------------------
  const expenseClaimById = new Map(rec.expenseClaims.map((c) => [c.id, c]));
  const paymentsByClaim = new Map();
  for (const p of rec.expensePayments) (paymentsByClaim.get(p.claimId) || paymentsByClaim.set(p.claimId, []).get(p.claimId)).push(p);
  for (const item of rec.expenseItems) {
    const claim = expenseClaimById.get(item.claimId);
    if (!claim) continue;
    if (!isKes(claim.currency)) { otherCurrency.costs += 1; continue; }
    const where = placeCost(rec, item, claim.hubId);
    const base = { side: "out", kind: "expenses", category: item.category || null, title: claim.number || "Expense claim", sub: [item.description, claim.claimantName].filter(Boolean).join(" · "), source: { type: "expense", id: claim.id, itemId: item.id } };
    if (basis === "earned") {
      lines.push(lineOf({ ...base, amount: item.amount, date: day(item.spentOn) }, where));
      continue;
    }
    const payments = paymentsByClaim.get(claim.id) || [];
    if (payments.length) {
      for (const p of payments) {
        const share = R.shareOfPayment(p.amount, item.amount, claim.approvedAmount);
        if (share > 0) lines.push(lineOf({ ...base, amount: share, date: day(p.paidAt) }, where));
      }
    } else if (claim.status === "paid" && claim.paidAt) {
      // Paid before part payments were recorded (1 Dec 2026): the whole line on the day it was paid.
      lines.push(lineOf({ ...base, amount: item.amount, date: day(claim.paidAt) }, where));
    }
  }

  // ---- Costs paid directly (phase 2) ----------------------------------------------------------------
  for (const c of rec.orgCosts) {
    if (c.currency && c.currency !== "KES") { otherCurrency.costs += 1; continue; }
    const date = basis === "earned" ? day(c.spentOn) : c.status === "paid" ? day(c.paidOn || c.spentOn) : null;
    if (!date) continue;
    lines.push(lineOf({
      side: "out", kind: "direct", category: c.category || null, amount: c.amount, date,
      title: c.number || "Cost", sub: [c.title, c.vendor].filter(Boolean).join(" · "), source: { type: "org_cost", id: c.id },
    }, placeCost(rec, c, null)));
  }

  return { lines: lines.filter((l) => l.date), otherCurrency };
}

// Where a cost counts (an expense line or a cost paid directly): its record, else the whole
// programme chosen for it, else its category's default, else Not linked (org-cost.rules.js).
function placeCost(rec, item, hubId) {
  const p = OR.placementOf(item, rec.categoryProgrammes);
  if (p.by === "link") return rec.resolver.forLink(item.linkType, item.linkId, hubId);
  if (p.by === "programme" || p.by === "category") {
    if (p.programme === "overheads") return { programme: "overheads", recordType: "overhead", recordId: "general", hubId };
    return { programme: p.programme, recordType: null, recordId: null, hubId };
  }
  return { programme: "unlinked", recordType: null, recordId: null, hubId };
}

// Beside the P&L, never in it.
function sideFigures(rec) {
  const waitingTeaching = rec.claims.filter((c) => c.type !== "bookings" && ["pending_supervisor", "pending_admin"].includes(c.status));
  const waitingExpenses = rec.expenseClaims.filter((c) => ["pending_supervisor", "pending_admin"].includes(c.status));
  return {
    waiting: {
      teaching: { count: waitingTeaching.length, amount: money(waitingTeaching.reduce((s, c) => s + Number(c.amount || 0), 0)) },
      expenses: { count: waitingExpenses.length, amount: money(waitingExpenses.reduce((s, c) => s + Number(c.totalAmount || 0), 0)) },
    },
    creditsHeld: money(rec.wallets.reduce((s, w) => s + Number(w.balance || 0), 0)),
    toPay: (() => { const due = rec.orgCosts.filter((c) => c.status === "to_pay"); return { count: due.length, amount: money(due.reduce((s, c) => s + Number(c.amount || 0), 0)) }; })(),
  };
}

module.exports = { loadRecords, buildLines, sideFigures, TYPE_WORDS };
