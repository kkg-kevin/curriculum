import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FiLink2 } from "react-icons/fi";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import { BRAND, card, cardHeading } from "../../../theme/brand";
import LinkPicker from "../../expenses/components/LinkPicker";
import { LINK_PATHS } from "../../expenses/services/expensesApi";
import { pnlApi } from "../services/pnlApi";

// "What is this invoice for?" on an invoice (admin side). Left empty, Profit & loss works it out from
// the invoice's type and the records behind it (a hub's invoice lands on that hub, a bootcamp
// sign-up on its run…); set here, the invoice lands on the record chosen — so a hub's training
// invoice and the transport claimed for it end up side by side. Billing → Edit to change.

export function useInvoiceLinkTypes(enabled = true) {
  return useQuery({ queryKey: ["billing", "link-types"], queryFn: pnlApi.invoiceLinkTypes, enabled, staleTime: 10 * 60 * 1000 });
}

export default function InvoiceLinkCard({ invoice }) {
  const { user } = useAuth();
  const isAdminSide = user && ["admin", "collaborator"].includes(user.role);
  const canEdit = isAdminSide && can(user, "billing", "edit");
  const { data: types = [] } = useInvoiceLinkTypes(!!isAdminSide && can(user, "billing", "view"));
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState({ linkType: invoice.linkType || null, linkId: invoice.linkId || null, linkLabel: invoice.linkLabel || null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!isAdminSide) return null;

  const save = async (next) => {
    setBusy(true); setError("");
    try {
      const saved = await pnlApi.setInvoiceLink(invoice.id, { linkType: next.linkType || null, linkId: next.linkId || null });
      setValue(saved);
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ["billing", "invoice", invoice.id] });
      queryClient.invalidateQueries({ queryKey: ["profit-loss"] });
    } catch (err) {
      setError(err?.response?.data?.message || "It couldn't be saved.");
    } finally { setBusy(false); }
  };
  const general = value.linkType === "general";
  const path = value.linkType && !general && value.linkId ? LINK_PATHS[value.linkType]?.(value.linkId) : null;
  const typeLabel = general ? "Other income" : types.find((t) => t.key === value.linkType)?.label || "Linked";

  return (
    <section className="no-print" style={{ ...card, padding: "16px 20px" }} aria-label="What this invoice is for">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h2 style={cardHeading}><FiLink2 size={13} /> What is this invoice for?</h2>
        {canEdit && !editing && <button type="button" onClick={() => setEditing(true)} style={btn}>{value.linkType ? "Change" : "Say what it's for"}</button>}
      </div>
      {!editing && (
        <p style={{ margin: "8px 0 0", fontSize: 13, color: BRAND.inkSoft, lineHeight: 1.5 }}>
          {value.linkType ? (
            <>{typeLabel}{!general && <> · {path ? <Link to={path} style={{ color: BRAND.mid, fontWeight: 800, textDecoration: "none" }}>{value.linkLabel || "a record"}</Link> : <strong>{value.linkLabel || "a record"}</strong>}</>}</>
          ) : (
            <span style={{ color: BRAND.muted }}>Not said. Profit & loss works it out from the invoice{invoice.invoiceType === "hub_subscription" ? " (this one counts under the hub it's billed to)" : ""}. Say what it's for to put it on a bootcamp, a class, an event or another record.</span>
          )}
        </p>
      )}
      {editing && (
        <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
          <LinkPicker types={types} value={value} onChange={setValue} idPrefix={`inv-${invoice.id}`} context="invoice" />
          {error && <p role="alert" style={{ margin: 0, fontSize: 12.5, color: BRAND.danger }}>{error}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" disabled={busy || (value.linkType && value.linkType !== "general" && !value.linkId)} onClick={() => save(value)} style={{ ...btn, background: BRAND.navy, color: "#fff", borderColor: BRAND.navy }}>{busy ? "Saving…" : "Save"}</button>
            {(invoice.linkType || value.linkType) && <button type="button" disabled={busy} onClick={() => save({ linkType: null })} style={btn}>Clear it</button>}
            <button type="button" disabled={busy} onClick={() => { setEditing(false); setError(""); }} style={btn}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

const btn = { font: "inherit", fontSize: 13, fontWeight: 800, padding: "7px 12px", borderRadius: 9, border: `1.5px solid ${BRAND.border}`, background: "#fff", color: BRAND.navy, cursor: "pointer" };
