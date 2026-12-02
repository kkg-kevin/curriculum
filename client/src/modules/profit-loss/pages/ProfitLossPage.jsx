import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiAlertCircle, FiCheck, FiCheckCircle, FiChevronDown, FiClock, FiDollarSign, FiLink2, FiPercent, FiTarget, FiTrendingDown, FiTrendingUp, FiX } from "react-icons/fi";
import { BRAND } from "../../../theme/brand";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import { readLocal, writeLocal } from "../../../utils/safeStorage";
import { HelpTip, PnlNav, TAB_KEYS } from "../components/nav";
import { KpiTiles, PageHeader, WorkbenchStyles } from "../../../components/ui/Workbench";
import { ksh, kshSigned, marginText, pnlApi, prettyDay } from "../services/pnlApi";
import { Change, CostKinds, Filters, LinesTable, PnlStyles, Profit, ShareBar, box, h2, muted, usePnlFilters } from "../components/kit";
import { FiChevronRight } from "react-icons/fi";
import MonthChart from "../components/MonthChart";
import CostsTab from "../components/CostsTab";
import SettingsTab from "../components/SettingsTab";
import HubsTab from "../components/HubsTab";
import TrendsTab from "../components/TrendsTab";
import BudgetsTab from "../components/BudgetsTab";

// Finance → Profit & loss (2 Dec 2026, server modules/profit-loss/). Money in against every cost —
// teaching pay, mentor pay, partner hubs' share, affiliate commissions, expense claims — for the
// whole organisation, then per programme (a row opens its records: each bootcamp run, hub, family…).
// Tabs (?tab=, components/nav.jsx) in three groups — Results: Overview · By programme · By hub ·
// Trends; Plan & record: Budgets · Costs paid directly; Tidy up: Not linked · Settings — each with a
// count of what waits there. UX pass (2 Dec 2026): a plain-language headline, "Needs a look", a
// first-use checklist, a "?" on words that need explaining, filters only where they apply.

// Which filters each tab uses.
const FILTERS_OF = { overview: "full", programmes: "full", hubs: "full", trends: "full", unlinked: "full", costs: "period" };

export default function ProfitLossPage() {
  const f = usePnlFilters();
  const [params, setParams] = useSearchParams();
  const tab = TAB_KEYS.includes(params.get("tab")) ? params.get("tab") : "overview";
  const { user } = useAuth();
  const setTab = (key) => { const next = new URLSearchParams(params); if (key === "overview") next.delete("tab"); else next.set("tab", key); setParams(next, { replace: true }); };
  const navigate = useNavigate();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["profit-loss", "summary", f.query],
    queryFn: () => pnlApi.summary(f.query),
    enabled: !!f.ready,
    staleTime: 30 * 1000,
  });
  // Budgets over, for the tab's count.
  const budgets = useQuery({ queryKey: ["profit-loss", "budgets"], queryFn: pnlApi.budgets, staleTime: 60 * 1000 });
  const t = data?.totals;
  const before = data?.previous;
  const counts = { unlinked: data?.notLinked?.lines || 0, costs: data?.toPay?.count || 0, budgets: budgets.data?.counts?.over || 0 };
  const linesOf = (extra) => `/profit-loss/lines${f.keep}${f.keep ? "&" : "?"}${new URLSearchParams(extra).toString()}`;

  return (
    <div className="pl">
      <PnlStyles />
      <WorkbenchStyles />
      <PageHeader title="Profit & loss" subtitle="What came in against everything it cost, for the whole organisation, each programme, each hub and each record." />
      <PnlNav tab={tab} onChange={setTab} counts={counts} />
      {FILTERS_OF[tab] && <Filters f={f} mode={FILTERS_OF[tab]} hubs={tab === "hubs" ? [] : data?.hubs || []} range={data ? { ...data.filters, allTime: data.allTime } : null} />}

      {isError && <div style={{ ...box, color: BRAND.danger }}>{error?.response?.data?.message || "The figures couldn't be loaded."}</div>}

      {["overview", "programmes"].includes(tab) && <KpiTiles loading={isLoading} tiles={[
        { key: "in", label: "Money in", icon: FiTrendingUp, value: t ? ksh(t.moneyIn) : "–", hint: t && <Change now={t.moneyIn} before={before?.moneyIn} /> },
        { key: "costs", label: "Costs", icon: FiTrendingDown, value: t ? ksh(t.costs) : "–", hint: t && <Change now={t.costs} before={before?.costs} invert /> },
        { key: "profit", label: <>{t && t.profit < 0 ? "Loss" : "Profit"} <HelpTip term="profit" /></>, icon: FiDollarSign, value: t ? kshSigned(t.profit) : "–", hint: t && <Change now={t.profit} before={before?.profit} /> },
        { key: "margin", label: <>Margin <HelpTip term="margin" /></>, icon: FiPercent, value: t ? marginText(t.margin) : "–", hint: before && `Period before: ${marginText(before.margin)}` },
      ]} />}

      {tab === "overview" && data && (
        <>
          <Headline data={data} />
          <NeedsALook data={data} budgetsOver={counts.budgets} onTab={setTab} />
          {can(user, "profit-loss", "edit") && <SetupChecklist data={data} onTab={setTab} />}
          <MonthChart months={data.months} />
          <div className="pl-two">
            <section style={box}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                <h2 style={h2}>By programme</h2>
                <button type="button" className="pl-btn" style={{ minHeight: 32, padding: "6px 10px" }} onClick={() => setTab("programmes")}>Full table</button>
              </div>
              <ProgrammeList rows={data.programmes} keep={f.keep} compact />
            </section>
            <div style={{ display: "grid", gap: 16 }}>
              <section style={box}>
                <h2 style={{ ...h2, marginBottom: 12 }}>What it cost</h2>
                <CostKinds kinds={data.costsByKind} onPick={(kind) => navigate(linesOf({ side: "out", kind }))} />
              </section>
            </div>
          </div>
          <HowCounted data={data} />
        </>
      )}

      {tab === "programmes" && data && (
        <section style={{ ...box, padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "16px 18px 6px" }}>
            <h2 style={{ ...h2, display: "flex", alignItems: "center", gap: 4 }}>Profit by programme <HelpTip term="overheads" label="What are overheads?" /></h2>
            <p style={{ ...muted, margin: "3px 0 0" }}>Open a programme to see each of its records. Overheads is work for the whole organisation{data.overheads?.method === "none" ? "; it isn't shared out across programmes (choose how in Settings)" : ", shared out as Settings says"}.</p>
          </div>
          <ProgrammeList rows={data.programmes} keep={f.keep} overheads={data.overheads} />
          {data.overheads?.method !== "none" && data.overheads?.cost > 0 && (
            <p style={{ ...muted, margin: 0, padding: "10px 18px 16px" }}>
              Overheads of {ksh(data.overheads.cost)} shared {data.overheads.method === "revenue" ? "by money in" : "by fixed shares"}: {ksh(data.overheads.shared)} carried by the programmes{data.overheads.left > 0 ? `, ${ksh(data.overheads.left)} left with Overheads` : ""}. Change it in Settings.
            </p>
          )}
        </section>
      )}

      {tab === "hubs" && <HubsTab f={f} />}
      {tab === "trends" && <TrendsTab f={f} />}
      {tab === "budgets" && <BudgetsTab />}
      {tab === "costs" && <CostsTab range={data ? { from: data.filters.from, to: data.filters.to } : null} />}
      {tab === "settings" && <SettingsTab />}

      {tab === "unlinked" && <Unlinked f={f} summary={data} onTab={setTab} />}
    </div>
  );
}

// The programmes as a table (wide) or cards (phones). `compact` drops the cost columns.
function ProgrammeList({ rows = [], keep, compact = false, overheads = null }) {
  const shared = !compact && overheads && overheads.method !== "none" && overheads.shared > 0;
  const navigate = useNavigate();
  if (!rows.length) return <p style={{ ...muted, margin: 0, padding: 16 }}>Nothing in this period.</p>;
  const open = (key) => navigate(`/profit-loss/p/${key}${keep}`);
  const teaching = (r) => r.costsByKind.find((k) => k.key === "teaching")?.amount || 0;
  const maxIn = Math.max(0, ...rows.map((r) => r.moneyIn));
  const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const totalIn = sum("moneyIn");
  return (
    <>
      <div className="pl-scroll pl-wide">
        <table className="pl-table">
          <thead><tr>
            <th>Programme</th><th className="num">Money in</th>
            {!compact && <th style={{ width: "12%" }}>Share of money in</th>}
            {!compact && <><th className="num">Teaching pay</th><th className="num">Other costs</th></>}
            {compact && <th className="num">Costs</th>}
            <th className="num">Profit</th><th className="num">Margin</th>
            {shared && <><th className="num">Share of overheads</th><th className="num">After overheads</th></>}
            <th aria-label="Open" />
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="click" tabIndex={0} onClick={() => open(r.key)} onKeyDown={(e) => { if (e.key === "Enter") open(r.key); }}>
                <td><div style={{ fontWeight: 800, color: BRAND.navy }}>{r.label}</div>{!compact && <div style={{ fontSize: 12, color: BRAND.muted }}>{r.records} {r.records === 1 ? "record" : "records"} · {r.lines} lines</div>}</td>
                <td className="num">{kshSigned(r.moneyIn)}</td>
                {!compact && <td><span style={{ display: "flex", alignItems: "center", gap: 6 }}><ShareBar value={r.moneyIn} max={maxIn} /><span style={{ fontSize: 11.5, color: BRAND.muted, minWidth: 30 }}>{totalIn > 0 && r.moneyIn > 0 ? `${Math.round((r.moneyIn / totalIn) * 100)}%` : ""}</span></span></td>}
                {!compact && <><td className="num">{kshSigned(teaching(r))}</td><td className="num">{kshSigned(r.costs - teaching(r))}</td></>}
                {compact && <td className="num">{kshSigned(r.costs)}</td>}
                <td className="num"><Profit value={r.profit} /></td>
                <td className="num" style={{ color: BRAND.muted }}>{r.margin == null ? "–" : `${r.margin}%`}</td>
                {shared && <><td className="num" style={{ color: BRAND.muted }}>{r.overheadShare ? kshSigned(r.overheadShare) : "–"}</td><td className="num">{r.key === "overheads" ? <span style={{ color: BRAND.muted }}>Left: {ksh(overheads.left)}</span> : <Profit value={r.profitAfterOverheads} />}</td></>}
                <td className="pl-chev"><FiChevronRight size={16} aria-hidden /></td>
              </tr>
            ))}
            {!compact && rows.length > 1 && (
              <tr className="pl-total">
                <td>All programmes</td><td className="num">{kshSigned(totalIn)}</td><td />
                <td className="num">{kshSigned(rows.reduce((s, r) => s + teaching(r), 0))}</td><td className="num">{kshSigned(sum("costs") - rows.reduce((s, r) => s + teaching(r), 0))}</td>
                <td className="num"><Profit value={sum("profit")} strong /></td><td className="num" style={{ color: BRAND.muted }}>{totalIn > 0 ? `${Math.round((sum("profit") / totalIn) * 1000) / 10}%` : "–"}</td>
                {shared && <><td className="num">{kshSigned(overheads.shared)}</td><td className="num"><Profit value={sum("profit")} /></td></>}
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="pl-cards" style={{ padding: 10 }}>
        {rows.map((r) => (
          <button key={r.key} type="button" onClick={() => open(r.key)} style={{ all: "unset", cursor: "pointer", border: `1px solid ${BRAND.line}`, borderRadius: 12, padding: 12, display: "grid", gap: 6 }}>
            <span style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}><strong style={{ color: BRAND.navy }}>{r.label}</strong><span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Profit value={r.profit} /><FiChevronRight size={16} color={BRAND.faint} aria-hidden /></span></span>
            {!compact && <ShareBar value={r.moneyIn} max={maxIn} />}
            <span style={{ fontSize: 12.5, color: BRAND.muted }}>In {kshSigned(r.moneyIn)} · costs {kshSigned(r.costs)}{r.margin != null ? ` · ${r.margin}%` : ""}{shared && r.overheadShare ? ` · after overheads ${kshSigned(r.profitAfterOverheads)}` : ""}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// One sentence of what the period came to, in words.
function Headline({ data }) {
  const t = data.totals;
  const p = data.previous;
  const when = data.allTime ? "Over all time" : data.filters.from === data.filters.to ? `On ${prettyDay(data.filters.from)}` : `From ${prettyDay(data.filters.from)} to ${prettyDay(data.filters.to)}`;
  const cash = data.filters.basis === "cash";
  const loss = t.profit < 0;
  let compare = null;
  if (p && (p.moneyIn || p.costs)) {
    const diff = t.profit - p.profit;
    compare = diff === 0 ? "The same result as the period before." : `That's ${ksh(Math.abs(diff))} ${diff > 0 ? "better" : "worse"} than the period before (${prettyDay(p.from)} – ${prettyDay(p.to)}).`;
  }
  return (
    <section style={{ ...box, borderLeft: `5px solid ${loss ? BRAND.gold : BRAND.mid}` }} aria-label="In short">
      <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: BRAND.ink }}>
        {when}, <strong>{ksh(t.moneyIn)}</strong> {cash ? "came in" : "was invoiced"} and <strong>{ksh(t.costs)}</strong> {cash ? "was paid out" : "was spent or owed"}
        {t.moneyIn || t.costs ? <>: a {loss ? "loss" : "profit"} of <strong style={{ color: loss ? BRAND.danger : BRAND.navy }}>{ksh(Math.abs(t.profit))}</strong>{t.margin != null ? <> ({t.margin}% of what came in)</> : null}.</> : "."}
      </p>
      {compare && <p style={{ margin: "4px 0 0", fontSize: 13.5, color: BRAND.muted }}>{compare}</p>}
    </section>
  );
}

// What waits for someone, each one click away. Nothing waiting = one quiet line.
function NeedsALook({ data, budgetsOver, onTab }) {
  const w = data.waiting;
  const claims = w.teaching.count + w.expenses.count;
  const n = data.notLinked.lines;
  const items = [
    n > 0 && { key: "unlinked", icon: FiLink2, title: `${n} ${n === 1 ? "line doesn't say what it was" : "lines don't say what they were"} for`, action: "Link them", onClick: () => onTab("unlinked") },
    data.toPay?.count > 0 && { key: "pay", icon: FiClock, title: `${data.toPay.count} ${data.toPay.count === 1 ? "cost" : "costs"} still to pay · ${ksh(data.toPay.amount)}`, action: "See costs", onClick: () => onTab("costs") },
    budgetsOver > 0 && { key: "budgets", icon: FiTarget, title: `${budgetsOver} ${budgetsOver === 1 ? "budget is" : "budgets are"} over`, action: "See budgets", onClick: () => onTab("budgets") },
    claims > 0 && { key: "claims", icon: FiAlertCircle, title: `${claims} ${claims === 1 ? "claim" : "claims"} waiting for approval · ${ksh(w.teaching.amount + w.expenses.amount)}`, action: w.teaching.count ? "Educator claims" : "Expenses", to: w.teaching.count ? "/billing?tab=claims" : "/expenses?tab=approve", note: "They count once approved." },
  ].filter(Boolean);
  if (!items.length) {
    return <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: BRAND.mid, fontWeight: 700 }}><FiCheckCircle size={16} /> Nothing needs a look: every line says what it was for, and nothing waits to be paid or approved.</p>;
  }
  return (
    <section aria-label="Needs a look" style={{ display: "grid", gap: 8 }}>
      <h2 style={{ ...h2, fontSize: 13, textTransform: "uppercase", letterSpacing: ".06em", color: BRAND.goldText }}>Needs a look</h2>
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" }}>
        {items.map((it) => {
          const Icon = it.icon;
          const inner = (
            <>
              <span style={{ width: 32, height: 32, borderRadius: 10, background: BRAND.goldTint, color: BRAND.goldText, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={16} /></span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <span style={{ display: "block", fontWeight: 800, fontSize: 13.5, color: BRAND.ink }}>{it.title}</span>
                {it.note && <span style={{ display: "block", fontSize: 12, color: BRAND.muted }}>{it.note}</span>}
              </span>
              <span style={{ fontSize: 13, fontWeight: 800, color: BRAND.mid, whiteSpace: "nowrap" }}>{it.action} →</span>
            </>
          );
          const style = { display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 12, border: `1.5px solid ${BRAND.goldBorder}`, background: "#FFFCF5", textDecoration: "none", cursor: "pointer", textAlign: "left", font: "inherit", minHeight: 52 };
          return it.to ? <Link key={it.key} to={it.to} style={style}>{inner}</Link> : <button key={it.key} type="button" onClick={it.onClick} style={style}>{inner}</button>;
        })}
      </div>
    </section>
  );
}

// Getting the most out of Profit & loss — shown until every step is done, or hidden.
function SetupChecklist({ data, onTab }) {
  const [hidden, setHidden] = useState(() => readLocal("pnl.setupHidden") === "1");
  const settings = useQuery({ queryKey: ["profit-loss", "settings"], queryFn: pnlApi.settings, staleTime: 5 * 60e3, enabled: !hidden });
  const schedules = useQuery({ queryKey: ["profit-loss", "schedules"], queryFn: pnlApi.schedules, staleTime: 5 * 60e3, enabled: !hidden });
  const templates = useQuery({ queryKey: ["profit-loss", "templates"], queryFn: pnlApi.templates, staleTime: 5 * 60e3, enabled: !hidden });
  if (hidden || !settings.data || !schedules.data || !templates.data) return null;
  const steps = [
    { key: "categories", done: Object.keys(settings.data.categoryProgrammes || {}).length > 0, title: "Say where each expense category counts", why: "An expense nobody linked then still lands on a programme.", tab: "settings" },
    { key: "regular", done: schedules.data.length > 0, title: "Add rent, salaries and other regular costs", why: "Costs the organisation pays itself are added on their dates.", tab: "costs" },
    { key: "budgets", done: (templates.data.templates || []).some((x) => x.lines.length), title: "Say what a bootcamp run (or an event, a hub) usually costs", why: "Each record then shows planned against actual.", tab: "budgets" },
    { key: "linked", done: data.notLinked.lines === 0, title: "Link what doesn't say what it was for", why: "With every line on a programme, each profit is right.", tab: "unlinked" },
  ];
  const done = steps.filter((x) => x.done).length;
  if (done === steps.length) return null;
  const hide = () => { writeLocal("pnl.setupHidden", "1"); setHidden(true); };
  return (
    <section style={box} aria-label="Getting set up">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <h2 style={h2}>Get the most out of Profit & loss</h2>
          <p style={{ ...muted, margin: "2px 0 0" }}>{done} of {steps.length} done</p>
        </div>
        <button type="button" className="pl-btn" style={{ minHeight: 32, padding: "5px 10px" }} onClick={hide}><FiX size={13} /> Hide</button>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: BRAND.track, overflow: "hidden", marginBottom: 12 }} aria-hidden><span style={{ display: "block", height: "100%", width: `${(done / steps.length) * 100}%`, background: BRAND.mid }} /></div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
        {steps.map((x, i) => (
          <li key={x.key} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span aria-hidden style={{ width: 24, height: 24, borderRadius: 999, display: "grid", placeItems: "center", flexShrink: 0, fontSize: 12, fontWeight: 900, background: x.done ? BRAND.mid : BRAND.canvas, color: x.done ? "#fff" : BRAND.muted, border: `1.5px solid ${x.done ? BRAND.mid : BRAND.border}` }}>{x.done ? <FiCheck size={13} /> : i + 1}</span>
            <span style={{ flex: "1 1 220px", minWidth: 0 }}>
              <span style={{ display: "block", fontWeight: 800, fontSize: 13.5, color: x.done ? BRAND.muted : BRAND.ink, textDecoration: x.done ? "line-through" : "none" }}>{x.title}{x.done ? <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}> (done)</span> : null}</span>
              {!x.done && <span style={{ display: "block", fontSize: 12.5, color: BRAND.muted }}>{x.why}</span>}
            </span>
            {!x.done && <button type="button" className="pl-btn" style={{ minHeight: 32, padding: "5px 10px" }} onClick={() => onTab(x.tab)}>Do it</button>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// How the figures are counted, folded away until wanted.
function HowCounted({ data }) {
  const [open, setOpen] = useState(false);
  return (
    <section style={{ ...box, padding: 0 }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ all: "unset", boxSizing: "border-box", width: "100%", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "14px 18px", minHeight: 44 }}>
        <span style={h2}>How these figures are counted</span>
        <FiChevronDown size={18} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s", color: BRAND.muted }} />
      </button>
      {open && (
        <div style={{ padding: "0 18px 16px", display: "grid", gap: 12, fontSize: 13 }}>
          <Item icon={FiTrendingUp} title="When owed (Earned) or when paid (Cash)">When owed counts invoices when issued and costs when approved or incurred: is the work profitable? When paid counts money on the day it moved: what happened to the bank balance?</Item>
          <Item icon={FiLink2} title="Every line belongs somewhere">An invoice goes to what it's for (a hub's invoice to that hub, a sign-up to its bootcamp run); an expense or a cost to what it's linked to, else its category's programme (Settings), else Not linked.</Item>
          <Item icon={FiDollarSign} title={`Credits families hold: ${ksh(data.creditsHeld)}`}>Mentor credits bought but not yet spent. They count as income when a session is booked with them, never when bought.</Item>
          <Item icon={FiClock} title="Claims count once approved">Educator and expense claims still waiting for approval aren't in the figures yet. Teaching done but not yet claimed isn't either, so the latest month can look better than it is.</Item>
          {(data.otherCurrency.invoices || data.otherCurrency.costs) ? <Item icon={FiAlertCircle} title="Other currencies">{data.otherCurrency.invoices + data.otherCurrency.costs} records in another currency are left out (not converted).</Item> : null}
          <Item icon={FiAlertCircle} title="Up to a minute behind">Figures are kept for a minute so the pages are quick; a change made elsewhere can take that long to show. Changes made in Profit & loss show at once.</Item>
        </div>
      )}
    </section>
  );
}
const Item = ({ icon: Icon, title, children }) => (
  <div style={{ display: "flex", gap: 10 }}>
    <span style={{ width: 30, height: 30, borderRadius: 9, background: BRAND.skyTint, color: BRAND.navy, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={15} /></span>
    <div style={{ minWidth: 0 }}><div style={{ fontWeight: 800 }}>{title}</div><div style={{ color: BRAND.muted, lineHeight: 1.5, marginTop: 2 }}>{children}</div></div>
  </div>
);

// Not linked, grouped by how each is fixed: expense lines by category (one default in Settings fixes a
// whole category), invoices (What is this invoice for?), costs paid directly (Where it counts).
function Unlinked({ f, summary, onTab }) {
  const { data, isLoading } = useQuery({
    queryKey: ["profit-loss", "lines", "unlinked", f.query],
    queryFn: () => pnlApi.lines({ ...f.query, programme: "unlinked" }),
    enabled: !!f.ready,
  });
  const settings = useQuery({ queryKey: ["profit-loss", "settings"], queryFn: pnlApi.settings, staleTime: 60e3 });
  const catName = (key) => settings.data?.categories?.find((c) => c.key === key)?.label || (key ? key : "No category");
  const lines = data?.lines || [];
  const groups = [];
  const byCategory = new Map();
  for (const l of lines.filter((x) => x.source?.type === "expense")) {
    const key = l.category || "";
    (byCategory.get(key) || byCategory.set(key, []).get(key)).push(l);
  }
  for (const [key, ls] of [...byCategory.entries()].sort((a, b) => b[1].length - a[1].length)) {
    groups.push({
      key: `exp-${key}`, title: `Expense claims · ${catName(key)}`, lines: ls,
      how: key ? `Open a claim and choose what each line was for, or make every ${catName(key).toLowerCase()} expense count under one programme at once.` : "Open each claim and choose what the line was for (it has no category to give a default to).",
      action: key ? { label: `Give ${catName(key)} a default`, onClick: () => onTab("settings") } : null,
    });
  }
  const direct = lines.filter((x) => x.source?.type === "org_cost");
  if (direct.length) groups.push({ key: "direct", title: "Costs paid directly", lines: direct, how: "Open the cost and choose Where it counts: one record, a whole programme, or its category.", action: { label: "Open Costs", onClick: () => onTab("costs") } });
  const invoices = lines.filter((x) => x.source?.type === "invoice");
  if (invoices.length) groups.push({ key: "invoices", title: "Invoices", lines: invoices, how: "Open the invoice and say What is this invoice for?" });
  const other = lines.filter((x) => !["expense", "org_cost", "invoice"].includes(x.source?.type));
  if (other.length) groups.push({ key: "other", title: "Other", lines: other, how: "Open each line to see where it came from." });

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section style={box}>
        <h2 style={{ ...h2, display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>Not linked to anything{summary ? ` · ${kshSigned(summary.notLinked.moneyIn - summary.notLinked.costs)}` : ""} <HelpTip term="unlinked" /></h2>
        <p style={{ ...muted, margin: "3px 0 0", maxWidth: 760 }}>{lines.length ? `${lines.length} ${lines.length === 1 ? "line says" : "lines say"} nothing about what ${lines.length === 1 ? "it was" : "they were"} for, so no programme carries ${lines.length === 1 ? "it" : "them"}. Grouped by how to fix them, the quickest first.` : "Money that doesn't say what it was for shows here."}</p>
      </section>
      {isLoading ? <p style={muted}>Loading…</p> : !lines.length ? (
        <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: BRAND.mid, fontWeight: 700 }}><FiCheckCircle size={16} /> Everything in this period is linked to something.</p>
      ) : groups.map((g) => {
        const total = g.lines.reduce((s2, l) => s2 + (l.side === "in" ? Number(l.amount) : -Number(l.amount)), 0);
        return (
          <section key={g.key} style={{ ...box, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "14px 18px 10px", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between" }}>
              <div style={{ minWidth: 0, flex: "1 1 320px" }}>
                <h3 style={{ ...h2, fontSize: 14 }}>{g.title} · {g.lines.length} {g.lines.length === 1 ? "line" : "lines"} · {kshSigned(total)}</h3>
                <p style={{ ...muted, margin: "3px 0 0" }}><strong style={{ color: BRAND.inkSoft }}>How to fix:</strong> {g.how}</p>
              </div>
              {g.action && <button type="button" className="pl-btn" onClick={g.action.onClick}>{g.action.label}</button>}
            </div>
            <LinesTable lines={g.lines} />
          </section>
        );
      })}
    </div>
  );
}
