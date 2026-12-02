import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiChevronRight, FiDollarSign, FiPercent, FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { pill } from "../../../theme/brand";
import { STATE_PILL } from "../components/BudgetParts";
import { HelpTip, Trail } from "../components/nav";
import { BRAND } from "../../../theme/brand";
import { KpiTiles, PageHeader, WorkbenchStyles } from "../../../components/ui/Workbench";
import { NO_RECORD, RECORD_NOUN, ksh, kshSigned, marginText, pnlApi } from "../services/pnlApi";
import { CostKinds, Filters, PnlStyles, Profit, SORTS, SearchBox, SortBy, box, h2, muted, sortRows, usePnlFilters } from "../components/kit";

// One programme of the P&L (/profit-loss/p/:programme): its figures, what it cost, and each of its
// records — a bootcamp run, a hub, a family, a pathway, a mentor… — each opening its own lines.

export default function ProgrammePnlPage() {
  const { programme } = useParams();
  const f = usePnlFilters();
  const navigate = useNavigate();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["profit-loss", "programme", programme, f.query],
    queryFn: () => pnlApi.programme(programme, f.query),
    enabled: !!f.ready,
    staleTime: 30 * 1000,
  });
  const summary = useQuery({ queryKey: ["profit-loss", "summary", f.query], queryFn: () => pnlApi.summary(f.query), enabled: !!f.ready, staleTime: 30 * 1000 });
  const t = data?.totals;
  const noun = RECORD_NOUN[programme] || "Record";
  const open = (r) => navigate(`/profit-loss/p/${programme}/r/${r.recordType || "none"}/${encodeURIComponent(r.recordId || "none")}${f.keep}`);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("money");
  // Each record's budget state, where it has one.
  const budgets = useQuery({ queryKey: ["profit-loss", "budgets"], queryFn: pnlApi.budgets, staleTime: 60 * 1000 });
  const budgetOf = useMemo(() => new Map((budgets.data?.budgets || []).map((b) => [`${b.recordType}:${b.recordId}`, b])), [budgets.data]);
  const all = data?.records || [];
  const records = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const found = all.filter((r) => words.every((w) => `${r.recordLabel || NO_RECORD[programme]} ${r.recordSub || ""}`.toLowerCase().includes(w)));
    return sortRows(found, sort, (r) => r.recordLabel || "");
  }, [all, q, sort, programme]);
  const sum = (k) => records.reduce((s, r) => s + (Number(r[k]) || 0), 0);

  return (
    <div className="pl">
      <PnlStyles />
      <WorkbenchStyles />
      <Trail steps={[{ label: "Profit & loss", to: `/profit-loss${f.keep}` }, { label: "By programme", to: `/profit-loss${f.keep}${f.keep ? "&" : "?"}tab=programmes` }, { label: data?.programme?.label || "Programme" }]} />
      <PageHeader title={data?.programme?.label || "Programme"} subtitle={`Each ${noun.toLowerCase()} with what came in, what it cost and the profit. Open one to see every invoice, payment and cost behind it.`} />
      <Filters f={f} hubs={summary.data?.hubs || []} exportParams={{ ...f.query, programme }} range={data ? { ...data.filters, allTime: f.filters.period === "all" } : null} />
      {isError && <div style={{ ...box, color: BRAND.danger }}>{error?.response?.data?.message || "The figures couldn't be loaded."}</div>}
      <KpiTiles loading={isLoading} tiles={[
        { key: "in", label: "Money in", icon: FiTrendingUp, value: t ? ksh(t.moneyIn) : "–" },
        { key: "costs", label: "Costs", icon: FiTrendingDown, value: t ? ksh(t.costs) : "–" },
        { key: "profit", label: t && t.profit < 0 ? "Loss" : "Profit", icon: FiDollarSign, value: t ? kshSigned(t.profit) : "–" },
        { key: "margin", label: <>Margin <HelpTip term="margin" /></>, icon: FiPercent, value: t ? marginText(t.margin) : "–" },
      ]} />
      {data?.overheadShare > 0 && (
        <p style={{ ...muted, margin: "-6px 0 0" }}>
          Its share of overheads: {kshSigned(data.overheadShare)} ({data.overheads.method === "revenue" ? "by money in" : "a fixed share"}) · profit after overheads <Profit value={data.profitAfterOverheads} />
        </p>
      )}
      {data && (
        <div className="pl-two">
          <section style={{ ...box, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "16px 18px 10px", display: "grid", gap: 10 }}>
              <h2 style={h2}>{all.length} {all.length === 1 ? noun.toLowerCase() : `${noun.toLowerCase()}s`}{records.length !== all.length ? ` · ${records.length} shown` : ""}</h2>
              {all.length > 3 && (
                <div className="pl-tools">
                  <SearchBox value={q} onChange={setQ} placeholder={`Search ${noun.toLowerCase()}s`} />
                  <SortBy value={sort} onChange={setSort} options={SORTS} />
                </div>
              )}
            </div>
            {!records.length ? <p style={{ ...muted, padding: 16, margin: 0 }}>{all.length ? "Nothing matches the search." : "Nothing in this period."}</p> : (
              <>
                <div className="pl-scroll pl-wide">
                  <table className="pl-table">
                    <thead><tr><th>{noun}</th><th className="num">Money in</th><th className="num">Costs</th><th className="num">Profit</th><th className="num">Margin</th><th>Budget</th><th aria-label="Open" /></tr></thead>
                    <tbody>{records.map((r) => (
                      <tr key={`${r.recordType}:${r.recordId}`} className="click" tabIndex={0} onClick={() => open(r)} onKeyDown={(e) => { if (e.key === "Enter") open(r); }}>
                        <td><div style={{ fontWeight: 800, color: BRAND.navy }}>{r.recordLabel || NO_RECORD[programme]}</div><div style={{ fontSize: 12, color: BRAND.muted }}>{[r.recordSub, `${r.lines} ${r.lines === 1 ? "line" : "lines"}`].filter(Boolean).join(" · ")}</div></td>
                        <td className="num">{kshSigned(r.moneyIn)}</td>
                        <td className="num">{kshSigned(r.costs)}</td>
                        <td className="num"><Profit value={r.profit} /></td>
                        <td className="num" style={{ color: BRAND.muted }}>{r.margin == null ? "–" : `${r.margin}%`}</td>
                        <td><BudgetTag b={budgetOf.get(`${r.recordType}:${r.recordId}`)} /></td>
                        <td className="pl-chev"><FiChevronRight size={16} aria-hidden /></td>
                      </tr>
                    ))}
                    {records.length > 1 && (
                      <tr className="pl-total"><td>{records.length === all.length ? "All" : "Shown"}</td><td className="num">{kshSigned(sum("moneyIn"))}</td><td className="num">{kshSigned(sum("costs"))}</td><td className="num"><Profit value={sum("profit")} strong /></td><td className="num" style={{ color: BRAND.muted }}>{sum("moneyIn") > 0 ? `${Math.round((sum("profit") / sum("moneyIn")) * 1000) / 10}%` : "–"}</td><td /><td /></tr>
                    )}
                    </tbody>
                  </table>
                </div>
                <div className="pl-cards" style={{ padding: 10 }}>
                  {records.map((r) => (
                    <button key={`c${r.recordType}:${r.recordId}`} type="button" onClick={() => open(r)} style={{ all: "unset", cursor: "pointer", border: `1px solid ${BRAND.line}`, borderRadius: 12, padding: 12, display: "grid", gap: 5 }}>
                      <span style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}><strong style={{ color: BRAND.navy, minWidth: 0, overflowWrap: "anywhere" }}>{r.recordLabel || NO_RECORD[programme]}</strong><span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Profit value={r.profit} /><FiChevronRight size={16} color={BRAND.faint} aria-hidden /></span></span>
                      <span style={{ fontSize: 12.5, color: BRAND.muted }}>In {kshSigned(r.moneyIn)} · costs {kshSigned(r.costs)}{r.recordSub ? ` · ${r.recordSub}` : ""}</span>
                      <BudgetTag b={budgetOf.get(`${r.recordType}:${r.recordId}`)} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
          <section style={box}>
            <h2 style={{ ...h2, marginBottom: 12 }}>What it cost</h2>
            <CostKinds kinds={data.costsByKind} onPick={(kind) => navigate(`/profit-loss/lines${f.keep}${f.keep ? "&" : "?"}programme=${programme}&side=out&kind=${kind}`)} />
          </section>
        </div>
      )}
    </div>
  );
}

// A record's budget at a glance ("Over budget · 130%"); nothing when it has none.
function BudgetTag({ b }) {
  if (!b) return null;
  const st = STATE_PILL[b.state] || STATE_PILL.within;
  return <span style={{ ...pill(st.tone), justifySelf: "start" }}>{st.label}{b.costs.used !== null ? ` · ${b.costs.used}%` : ""}</span>;
}
