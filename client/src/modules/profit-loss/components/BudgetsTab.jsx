import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FiAlertTriangle, FiEdit2, FiTarget } from "react-icons/fi";
import { BRAND, pill } from "../../../theme/brand";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import LinkPicker from "../../expenses/components/LinkPicker";
import { BUDGET_RECORD_TYPES, QUANTITY_WORD, ksh, pnlApi } from "../services/pnlApi";
import { Meter, STATE_PILL, TemplateEditor, categoryName } from "./BudgetParts";
import { Chips, SearchBox, box, h2, muted } from "./kit";

// Profit & loss → Budgets (phase 3): what each programme's records usually cost (templates), every
// budget set against what actually happened (over budget first), and setting a new one.

const btn = { font: "inherit", fontSize: 13, fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", borderRadius: 9, border: `1.5px solid ${BRAND.border}`, background: "#fff", color: BRAND.navy, cursor: "pointer", minHeight: 36, whiteSpace: "nowrap" };
// The programme a record's P&L page sits under (the page itself shows every line of the record).
const PROGRAMME_OF_TYPE = { bootcamp: "bootcamp", competition: "competition", general_event: "event", hub: "hubs", household: "home_learning", club: "tech_club" };
const recordPage = (programme, type, id) => `/profit-loss/p/${programme}/r/${type}/${encodeURIComponent(id)}?period=all`;

export default function BudgetsTab() {
  const { user } = useAuth();
  const canEdit = can(user, "profit-loss", "edit");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [pick, setPick] = useState({ linkType: null, linkId: null, linkLabel: null });
  const tpl = useQuery({ queryKey: ["profit-loss", "templates"], queryFn: pnlApi.templates });
  const all = useQuery({ queryKey: ["profit-loss", "budgets"], queryFn: pnlApi.budgets });
  const types = useQuery({ queryKey: ["profit-loss", "link-types"], queryFn: pnlApi.linkTypes, staleTime: 10 * 60e3 });
  const budgetTypes = (types.data || []).filter((t) => BUDGET_RECORD_TYPES.includes(t.key));
  const every = all.data?.budgets || [];
  const [show, setShow] = useState("all");
  const [q, setQ] = useState("");
  const count = (fn) => every.filter(fn).length;
  const SHOW = {
    all: () => true,
    over: (b) => b.state === "over",
    within: (b) => b.state === "within",
    number: (b) => b.missing.length > 0,
    nothing: (b) => b.state === "nothing_yet",
  };
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return every.filter(SHOW[show] || SHOW.all).filter((b) => words.every((w) => `${b.label} ${b.programmeLabel}`.toLowerCase().includes(w)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [every, show, q]);
  const hasTemplate = (tpl.data?.templates || []).some((x) => x.lines.length);

  const choose = (v) => {
    setPick(v);
    if (v.linkType && v.linkId) navigate(recordPage(PROGRAMME_OF_TYPE[v.linkType], v.linkType, v.linkId));
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <ol aria-label="How budgets work" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
        {[
          { n: 1, title: "Say what a programme usually costs", text: "A template per programme, below.", done: hasTemplate },
          { n: 2, title: "Choose a record to budget", text: "A bootcamp run, an event, a hub, a family…", done: every.length > 0 },
          { n: 3, title: "Watch planned against actual", text: `Over by ${all.data?.alertPercent ?? 10}% and the admins are told.`, done: false },
        ].map((x) => (
          <li key={x.n} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", borderRadius: 12, background: "#fff", border: `1.5px solid ${BRAND.border}` }}>
            <span aria-hidden style={{ width: 24, height: 24, borderRadius: 999, display: "grid", placeItems: "center", flexShrink: 0, fontSize: 12, fontWeight: 900, background: x.done ? BRAND.mid : BRAND.canvas, color: x.done ? "#fff" : BRAND.muted, border: `1.5px solid ${x.done ? BRAND.mid : BRAND.border}` }}>{x.n}</span>
            <span style={{ minWidth: 0 }}><span style={{ display: "block", fontWeight: 800, fontSize: 13.5 }}>{x.title}</span><span style={{ display: "block", fontSize: 12.5, color: BRAND.muted }}>{x.text}</span></span>
          </li>
        ))}
      </ol>
      <section style={{ ...box, padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "16px 18px 8px", display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ ...h2, display: "flex", alignItems: "center", gap: 7 }}><FiTarget size={15} /> Budgets</h2>
            <p style={{ ...muted, margin: "3px 0 0", maxWidth: 720 }}>
              What a bootcamp run, an event, a hub or a family was expected to cost, against what it did. Budgets never change the Profit & loss figures.
              {all.data ? ` Admins are told when one goes over by ${all.data.alertPercent}% (Settings).` : ""}
            </p>
          </div>
          {all.data?.counts?.over > 0 && <span style={pill("waiting")}><FiAlertTriangle size={12} /> {all.data.counts.over} over budget</span>}
        </div>
        {canEdit && (
          <div style={{ padding: "4px 18px 14px", maxWidth: 720 }}>
            <LinkPicker types={budgetTypes} value={pick} onChange={choose} idPrefix="budget-for" context="budget" />
            <p style={{ ...muted, margin: "4px 0 0" }}>Choose a record to set or change its budget.</p>
          </div>
        )}
        {every.length > 0 && (
          <div className="pl-tools" style={{ padding: "0 18px 12px" }}>
            <Chips label="Show" value={show} onChange={setShow} options={[
              { key: "all", label: "All", count: every.length },
              { key: "over", label: "Over budget", count: count(SHOW.over) },
              { key: "within", label: "Within", count: count(SHOW.within) },
              ...(count(SHOW.number) ? [{ key: "number", label: "Needs a number", count: count(SHOW.number) }] : []),
              ...(count(SHOW.nothing) ? [{ key: "nothing", label: "No costs yet", count: count(SHOW.nothing) }] : []),
            ]} />
            {every.length > 5 && <SearchBox value={q} onChange={setQ} placeholder="Search budgets" />}
          </div>
        )}
        {all.isLoading ? <p style={{ ...muted, padding: 16 }}>Loading…</p> : !list.length ? (
          <p style={{ ...muted, padding: "0 18px 18px", margin: 0 }}>{every.length ? "None like that." : "No budgets yet. Set a template for a programme below, then choose a record above."}</p>
        ) : (
          <div style={{ display: "grid", gap: 8, padding: "0 12px 14px" }}>
            {list.map((b) => (
              <Link key={`${b.recordType}:${b.recordId}`} to={recordPage(b.programme, b.recordType, b.recordId)}
                style={{ border: `1px solid ${b.alert ? BRAND.goldBorder : BRAND.line}`, background: b.alert ? "#FFFCF5" : "#fff", borderRadius: 12, padding: 12, display: "grid", gap: 8, textDecoration: "none", color: "inherit" }}>
                <span style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ minWidth: 0 }}>
                    <strong style={{ color: BRAND.navy, overflowWrap: "anywhere" }}>{b.label || "A record"}</strong>
                    <span style={{ display: "block", fontSize: 12, color: BRAND.muted }}>{b.programmeLabel} · {b.periodLabel}{b.quantities.learners !== null ? ` · ${b.quantities.learners} learners` : ""}</span>
                  </span>
                  <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{ksh(b.costs.actual)} <span style={{ color: BRAND.muted, fontWeight: 600 }}>of {ksh(b.costs.planned)}</span></span>
                    <span style={pill(STATE_PILL[b.state]?.tone || "neutral")}>{STATE_PILL[b.state]?.label}</span>
                  </span>
                </span>
                <Meter planned={b.costs.planned} actual={b.costs.actual} />
                {(b.overLines.length > 0 || b.missing.length > 0) && (
                  <span style={{ fontSize: 12, color: BRAND.goldText, fontWeight: 700 }}>
                    {b.overLines.length ? `Over on: ${b.overLines.map((x) => categoryName(tpl.data?.categories, x) || x).join(", ")}` : ""}
                    {b.overLines.length && b.missing.length ? " · " : ""}
                    {b.missing.length ? `Needs the number of ${b.missing.map((m) => QUANTITY_WORD[m]).join(" and ")}` : ""}
                  </span>
                )}
              </Link>
            ))}
          </div>
        )}
      </section>

      <section style={box}>
        <h2 style={h2}>What each programme usually costs</h2>
        <p style={{ ...muted, margin: "3px 0 12px", maxWidth: 720 }}>A template per programme: the lines a new budget starts with (e.g. a bootcamp run: venue hire fixed, kits per learner, facilitators per day). Each budget can then be changed on its own.</p>
        {tpl.isLoading ? <p style={muted}>Loading…</p> : (
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))" }}>
            {(tpl.data?.templates || []).map((t) => (
              <div key={t.programme} style={{ border: `1px solid ${BRAND.line}`, borderRadius: 12, padding: 12, display: "grid", gap: 6, alignContent: "start" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <strong>{t.label}</strong>
                  {canEdit && <button type="button" style={{ ...btn, padding: "5px 10px", minHeight: 30 }} onClick={() => setEditing(t)}><FiEdit2 size={13} /> {t.lines.length ? "Change" : "Set up"}</button>}
                </div>
                {t.lines.length ? (
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: BRAND.inkSoft, lineHeight: 1.6 }}>
                    {t.lines.slice(0, 5).map((l) => <li key={l.id}>{l.label || categoryName(tpl.data.categories, l.category)}: {ksh(l.amount)} {tpl.data.bases[l.basis]?.label.toLowerCase()}</li>)}
                    {t.lines.length > 5 && <li>and {t.lines.length - 5} more</li>}
                  </ul>
                ) : <span style={{ ...muted }}>No template yet.</span>}
                {t.revenue && <span style={{ fontSize: 12.5, color: BRAND.muted }}>Money expected in: {ksh(t.revenue.amount)} {t.revenue.basis === "per_learner" ? "per learner" : ""}</span>}
              </div>
            ))}
          </div>
        )}
      </section>

      {editing && tpl.data && (
        <TemplateEditor template={editing} categories={tpl.data.categories} bases={tpl.data.bases} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); queryClient.invalidateQueries({ queryKey: ["profit-loss"] }); }} />
      )}
    </div>
  );
}
