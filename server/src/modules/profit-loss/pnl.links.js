const db = require("../../config/db");
const Links = require("../expenses/expense.links");
const { workspaceKeyOf } = require("../expenses/expense.context");
const { adminIdsOf } = require("../../shared/utils/organisation");
const R = require("./pnl.rules");

// The workspace a P&L request is about, and what an invoice says it was for.

// The organisation key (what every ownerAdminId column holds), every key older rows may carry (its
// admins' own ids) and its hubs — removed ones too, whose invoices are still history.
async function workspaceOf(req) {
  const key = await workspaceKeyOf(req.ownerAdminId);
  if (!key) throw Object.assign(new Error("This account isn't part of a workspace"), { statusCode: 403 });
  return workspaceFromKey(key, req.user?.id || null);
}

// The same, from an organisation key (background jobs).
async function workspaceFromKey(key, userId = null) {
  const ownerKeys = [...new Set([key, ...(await adminIdsOf(key))])];
  const hubIds = await db("learning_hubs").whereIn("ownerAdminId", ownerKeys).pluck("id");
  return { key, ownerKeys, hubIds, userId };
}

const linkCtx = (ws) => ({ role: "admin", ownerAdminId: ws.key, userId: ws.userId });

// The kinds of record an invoice may be linked to, for the picker.
function invoiceLinkTypes() {
  return Links.TYPES.filter((t) => R.INVOICE_LINK_TYPES.includes(t.key)).map(({ key, label, group }) => ({ key, label, group }));
}

// Checks an invoice's link and names it. { linkType: null } clears it; "general" = income not tied to
// one record. Refuses a record outside the workspace.
async function resolveInvoiceLink(ws, { linkType, linkId }) {
  if (!linkType) return { linkType: null, linkId: null, linkLabel: null };
  if (linkType !== R.GENERAL && !R.INVOICE_LINK_TYPES.includes(linkType)) {
    throw Object.assign(new Error("Choose what the invoice was for from the list"), { statusCode: 400 });
  }
  let line;
  try {
    [line] = await Links.resolveLines(linkCtx(ws), [{ linkType, linkId: linkType === R.GENERAL ? null : linkId }]);
  } catch (err) {
    // The expense wording, said about an invoice.
    err.message = String(err.message).replace("you can't claim for", "outside this workspace").replace(/expense/g, "invoice");
    throw err;
  }
  return { linkType: line.linkType, linkId: line.linkId || null, linkLabel: line.linkLabel || null };
}

module.exports = { workspaceOf, workspaceFromKey, invoiceLinkTypes, resolveInvoiceLink };
