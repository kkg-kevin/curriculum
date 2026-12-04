import { useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { FiChevronRight, FiCreditCard, FiSearch } from "react-icons/fi";
import Avatar from "../../../components/ui/Avatar";
import { PageHeader } from "../../../components/ui/Workbench";
import { BRAND, FONT, card } from "../../../theme/brand";
import { TYPE_LABELS } from "../../billing/components/StatusPill";
import { childLabels } from "../childNames";
import { childColor } from "./childColors";
import { formatDay, formatMoney, plural } from "../format";

// A parent's invoices (Payments → Invoices, 4 Dec 2026): what's to pay first, then every invoice
// grouped by the child it's for, in plain words. The same invoices the billing page lists; each
// opens the same invoice page, where paying happens.

const OPEN = ["issued", "partially_paid", "overdue"];
const STATE = {
  issued: { label: "To pay", bg: BRAND.goldTint, color: BRAND.goldText, border: BRAND.goldBorder },
  partially_paid: { label: "Part paid", bg: BRAND.goldTint, color: BRAND.goldText, border: BRAND.goldBorder },
  overdue: { label: "Overdue", bg: "#FFF4E5", color: "#9A5B00", border: "#F7C77A" },
  paid: { label: "Paid", bg: BRAND.skyTint, color: BRAND.navy, border: BRAND.skyBorder },
  cancelled: { label: "Cancelled", bg: "#F3F4F6", color: "#6B7280", border: "#E5E7EB" },
  void: { label: "Cancelled", bg: "#F3F4F6", color: "#6B7280", border: "#E5E7EB" },
  draft: { label: "Not sent yet", bg: "#F3F4F6", color: "#6B7280", border: "#E5E7EB" },
};
const FILTERS = [
  { key: "open", label: "To pay", test: (i) => OPEN.includes(i.status) },
  { key: "overdue", label: "Overdue", test: (i) => i.status === "overdue" },
  { key: "paid", label: "Paid", test: (i) => i.status === "paid" },
  { key: "all", label: "All", test: () => true },
];
const dayOf = (v) => (v ? String(v).slice(0, 10) : "");
const byDue = (a, b) => (dayOf(a.dueAt) || "9999").localeCompare(dayOf(b.dueAt) || "9999");
const PER_GROUP = 8;

function StatePill({ status }) {
  const s = STATE[status] || STATE.issued;
  return <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 800, background: s.bg, color: s.color, border: `1px solid ${s.border}`, whiteSpace: "nowrap" }}>{s.label}</span>;
}

function InvoiceRow({ invoice, base }) {
  const open = OPEN.includes(invoice.status);
  const what = [TYPE_LABELS[invoice.invoiceType] || "Invoice", invoice.periodLabel].filter(Boolean).join(" · ");
  const when = open
    ? (invoice.dueAt ? `Due ${formatDay(dayOf(invoice.dueAt))}` : "No due date")
    : invoice.status === "paid" && invoice.paidAt ? `Paid ${formatDay(dayOf(invoice.paidAt))}` : `Sent ${formatDay(dayOf(invoice.issuedAt || invoice.createdAt))}`;
  return (
    <Link to={`${base}/${invoice.id}`} className="pi-row" style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 16px", borderTop: `1px solid ${BRAND.line}`, textDecoration: "none", color: BRAND.ink }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14 }}>{what}</strong>
          <StatePill status={invoice.status} />
        </span>
        <span style={{ display: "block", fontSize: 12.5, color: BRAND.muted, marginTop: 3 }}>{invoice.invoiceNumber} · {when}</span>
      </span>
      <span style={{ textAlign: "right", flexShrink: 0 }}>
        <span style={{ display: "block", fontSize: 15, fontWeight: 900, color: BRAND.navy, fontVariantNumeric: "tabular-nums" }}>{formatMoney(open ? invoice.amountDue : invoice.total, invoice.currency)}</span>
        {open && Number(invoice.amountDue) !== Number(invoice.total) && <span style={{ display: "block", fontSize: 11.5, color: BRAND.muted }}>of {formatMoney(invoice.total, invoice.currency)}</span>}
      </span>
      <FiChevronRight color={BRAND.faint} style={{ flexShrink: 0 }} />
    </Link>
  );
}

function Group({ title, child, index, invoices, base }) {
  const [all, setAll] = useState(false);
  const shown = all ? invoices : invoices.slice(0, PER_GROUP);
  const due = invoices.filter((i) => OPEN.includes(i.status)).reduce((s, i) => s + Number(i.amountDue || 0), 0);
  return (
    <section style={{ ...card, overflow: "hidden", padding: 0 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px" }}>
        {child ? <Avatar firstName={child.firstName} lastName={child.lastName} photo={child.photo} size={32} borderColor={childColor(index)} />
          : <span style={{ width: 32, height: 32, borderRadius: "50%", background: BRAND.skyTint, color: BRAND.navy, display: "grid", placeItems: "center" }}><FiCreditCard size={15} /></span>}
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: BRAND.ink, flex: 1, minWidth: 0 }}>{title}</h2>
        <span style={{ fontSize: 12.5, color: due > 0 ? BRAND.goldText : BRAND.muted, fontWeight: 700 }}>{due > 0 ? `${formatMoney(due)} to pay` : plural(invoices.length, "invoice")}</span>
      </header>
      {shown.map((inv) => <InvoiceRow key={inv.id} invoice={inv} base={base} />)}
      {invoices.length > PER_GROUP && (
        <button type="button" onClick={() => setAll((v) => !v)} style={{ width: "100%", padding: "11px 16px", border: 0, borderTop: `1px solid ${BRAND.line}`, background: "#FAFBFC", color: BRAND.mid, fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: FONT }}>
          {all ? "Show fewer" : `Show all ${invoices.length}`}
        </button>
      )}
    </section>
  );
}

export default function ParentInvoices({ invoices = [], loading = false, base = "/parent/invoices" }) {
  const ctx = useOutletContext() || {};
  const children = useMemo(() => ctx.children || [], [ctx.children]);
  const labels = useMemo(() => childLabels(children), [children]);
  const open = useMemo(() => invoices.filter((i) => OPEN.includes(i.status)).sort(byDue), [invoices]);
  const [filter, setFilter] = useState(null);
  const [q, setQ] = useState("");
  const active = filter || (open.length ? "open" : "all");
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, invoices.filter(f.test).length]));
  const toPay = open.reduce((s, i) => s + Number(i.amountDue || 0), 0);
  const overdue = open.filter((i) => i.status === "overdue").length;
  const next = open[0];

  const groups = useMemo(() => {
    const test = FILTERS.find((f) => f.key === active).test;
    const term = q.trim().toLowerCase();
    const list = invoices.filter(test).filter((i) => !term || `${i.invoiceNumber} ${TYPE_LABELS[i.invoiceType] || ""} ${i.periodLabel || ""} ${labels.get(i.learnerId) || ""}`.toLowerCase().includes(term));
    const sorted = active === "open" || active === "overdue" ? [...list].sort(byDue) : [...list].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    const out = children.map((c, index) => ({ key: c.id, title: `For ${labels.get(c.id)}`, child: c, index, invoices: sorted.filter((i) => i.learnerId === c.id) }));
    const known = new Set(children.map((c) => c.id));
    out.push({ key: "family", title: "For the family", child: null, index: 0, invoices: sorted.filter((i) => !known.has(i.learnerId)) });
    return out.filter((g) => g.invoices.length);
  }, [invoices, active, q, children, labels]);

  return (
    <div style={{ fontFamily: FONT, display: "flex", flexDirection: "column", gap: 16 }}>
      <style>{`.pi-row:hover { background: #F8FAFC; } .pi-row:focus-visible { outline: 2px solid #2e7db5; outline-offset: -2px; }`}</style>
      <PageHeader title="Invoices" subtitle="What's billed for your children. Open one to pay it, see what it covers or choose to pay in parts." />

      {!loading && (toPay > 0 ? (
        <section style={{ ...card, padding: "18px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", background: BRAND.goldTint, borderColor: BRAND.goldBorder }}>
          <div style={{ flex: "1 1 240px", minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: BRAND.goldText, textTransform: "uppercase", letterSpacing: "0.05em" }}>To pay</div>
            <div style={{ fontSize: 30, fontWeight: 900, color: BRAND.navy, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>{formatMoney(toPay, next?.currency)}</div>
            <div style={{ fontSize: 13, color: BRAND.inkSoft, marginTop: 2 }}>
              {plural(open.length, "invoice")}{overdue ? ` · ${overdue} overdue` : ""}{next?.dueAt ? ` · next due ${formatDay(dayOf(next.dueAt))}` : ""}
              {open.length > 1 ? ` · Pay now opens ${next.invoiceNumber} first` : ""}
            </div>
          </div>
          <Link to={`${base}/${next.id}`} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "12px 20px", minHeight: 44, borderRadius: 12, background: BRAND.gold, color: BRAND.navy, fontWeight: 900, fontSize: 14.5, textDecoration: "none" }}>
            <FiCreditCard /> Pay now
          </Link>
        </section>
      ) : invoices.length > 0 && (
        <section style={{ ...card, padding: "14px 18px", fontSize: 14, color: BRAND.inkSoft, background: BRAND.skyTint, borderColor: BRAND.skyBorder }}>Nothing to pay right now.</section>
      ))}

      {invoices.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {FILTERS.filter((f) => f.key === "all" || counts[f.key] > 0 || f.key === active).map((f) => {
            const on = active === f.key;
            return (
              <button key={f.key} type="button" aria-pressed={on} onClick={() => setFilter(f.key)} style={{ padding: "8px 14px", minHeight: 38, borderRadius: 999, border: `1.5px solid ${on ? BRAND.navy : BRAND.border}`, background: on ? BRAND.navy : "#fff", color: on ? "#fff" : BRAND.inkSoft, fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: FONT }}>
                {f.label} <span style={{ opacity: 0.7 }}>{counts[f.key]}</span>
              </button>
            );
          })}
          <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, padding: "0 12px", minHeight: 38, borderRadius: 10, border: `1.5px solid ${BRAND.border}`, background: "#fff", flex: "0 1 260px", minWidth: 180 }}>
            <FiSearch color={BRAND.faint} />
            <input aria-label="Search invoices" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice number or child" style={{ border: 0, outline: "none", fontSize: 16, width: "100%", fontFamily: FONT, background: "transparent" }} />
          </label>
        </div>
      )}

      {loading ? <p style={{ color: BRAND.faint, fontSize: 14 }}>Loading invoices…</p>
        : invoices.length === 0 ? (
          <section style={{ ...card, padding: "34px 20px", textAlign: "center" }}>
            <strong style={{ fontSize: 15, color: BRAND.ink }}>No invoices yet</strong>
            <p style={{ margin: "6px 0 0", fontSize: 13.5, color: BRAND.muted }}>When your children&apos;s learning centre bills you, it shows here and you&apos;re sent an email.</p>
          </section>
        ) : groups.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13.5, color: BRAND.muted }}>No invoices match. Try another filter or search.</p>
        ) : groups.map((g) => <Group key={g.key} title={g.title} child={g.child} index={g.index} invoices={g.invoices} base={base} />)}
    </div>
  );
}
