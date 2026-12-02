import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiChevronRight } from "react-icons/fi";
import { useQuery } from "@tanstack/react-query";
import { BRAND } from "../../../theme/brand";
import { kshSigned, pnlApi, prettyDay } from "../services/pnlApi";
import { Profit, SORTS, SortBy, box, h2, muted, sortRows } from "./kit";

// Profit & loss → By hub (phase 3): every hub side by side. A line belongs to the hub it names (the
// hub an invoice is for, a class's hub, a cost linked to the hub…); organisation-wide costs and
// families with no hub sit on their own row. Opening a hub filters the whole P&L to it.

export default function HubsTab({ f }) {
  const query = { ...f.query, hubId: "" };
  const { data, isLoading } = useQuery({ queryKey: ["profit-loss", "hubs", query], queryFn: () => pnlApi.hubs(query), enabled: !!f.ready, staleTime: 30e3 });
  const [sort, setSort] = useState("money");
  // Hubs first in the chosen order; the organisation-wide row always last.
  const rows = useMemo(() => {
    const list = data?.hubs || [];
    return [...sortRows(list.filter((r) => r.hubId), sort, (r) => r.name), ...list.filter((r) => !r.hubId)];
  }, [data, sort]);
  const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  // Two hubs with one name: their status (when not active) and the day each was added tell them apart.
  const repeated = new Set(rows.map((r) => r.name).filter((n, i, all) => all.indexOf(n) !== i));
  const codeOf = (r) => (repeated.has(r.name) ? [r.status && !["active", "removed"].includes(r.status) ? r.status[0].toUpperCase() + r.status.slice(1) : null, r.addedOn ? `added ${prettyDay(r.addedOn)}` : null].filter(Boolean).join(", ") || null : null);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.profit)));
  const open = (r) => (r.hubId ? `/profit-loss?${new URLSearchParams({ ...(f.keep ? Object.fromEntries(new URLSearchParams(f.keep.slice(1))) : {}), hubId: r.hubId }).toString()}` : null);
  return (
    <section style={{ ...box, padding: 0, overflow: "hidden" }}>
      <div style={{ padding: "16px 18px 6px" }}>
        <h2 style={h2}>Profit by hub</h2>
        <p style={{ ...muted, margin: "3px 0 0", maxWidth: 760 }}>Each hub with what came in through it and what it cost. Open one to see the whole Profit & loss for that hub. Costs for the whole organisation (rent, the central team) aren't any hub's, so they sit on their own row.</p>
        {rows.length > 3 && <div className="pl-tools" style={{ marginTop: 10 }}><SortBy value={sort} onChange={setSort} options={SORTS} /></div>}
      </div>
      {isLoading ? <p style={{ ...muted, padding: 16 }}>Loading…</p> : !rows.length ? <p style={{ ...muted, padding: 16, margin: 0 }}>Nothing in this period.</p> : (
        <>
          <div className="pl-scroll pl-wide">
            <table className="pl-table">
              <thead><tr><th>Hub</th><th className="num">Money in</th><th className="num">Costs</th><th className="num">Profit</th><th style={{ width: "20%" }}>Profit or loss</th><th className="num">Margin</th><th aria-label="Open" /></tr></thead>
              <tbody>{rows.map((r) => {
                const to = open(r);
                return (
                  <tr key={r.hubId || "none"}>
                    <td>
                      <div style={{ fontWeight: 800 }}>{to ? <Link to={to} style={{ color: BRAND.navy, textDecoration: "none" }}>{r.name}</Link> : r.name}</div>
                      <div style={{ fontSize: 12, color: BRAND.muted }}>{[codeOf(r), r.town, r.homeLearning ? "Home Learning" : null, r.removed ? "Removed" : null, `${r.lines} ${r.lines === 1 ? "line" : "lines"}`].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="num">{kshSigned(r.moneyIn)}</td>
                    <td className="num">{kshSigned(r.costs)}</td>
                    <td className="num"><Profit value={r.profit} /></td>
                    <td><Bar value={r.profit} max={max} /></td>
                    <td className="num" style={{ color: BRAND.muted }}>{r.margin == null ? "–" : `${r.margin}%`}</td>
                    <td className="pl-chev">{to ? <FiChevronRight size={16} aria-hidden /> : null}</td>
                  </tr>
                );
              })}
              {rows.length > 1 && (
                <tr className="pl-total"><td>All hubs and the organisation</td><td className="num">{kshSigned(sum("moneyIn"))}</td><td className="num">{kshSigned(sum("costs"))}</td><td className="num"><Profit value={sum("profit")} strong /></td><td /><td className="num" style={{ color: BRAND.muted }}>{sum("moneyIn") > 0 ? `${Math.round((sum("profit") / sum("moneyIn")) * 1000) / 10}%` : "–"}</td><td /></tr>
              )}
              </tbody>
            </table>
          </div>
          <div className="pl-cards" style={{ padding: 10 }}>
            {rows.map((r) => {
              const to = open(r);
              const body = (
                <>
                  <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong style={{ color: BRAND.navy, minWidth: 0, overflowWrap: "anywhere" }}>{r.name}</strong><Profit value={r.profit} /></span>
                  <span style={{ fontSize: 12.5, color: BRAND.muted }}>{[codeOf(r), r.town].filter(Boolean).map((x) => `${x} · `).join("")}In {kshSigned(r.moneyIn)} · costs {kshSigned(r.costs)}{r.margin != null ? ` · ${r.margin}%` : ""}</span>
                  <Bar value={r.profit} max={max} />
                </>
              );
              const style = { border: `1px solid ${BRAND.line}`, borderRadius: 12, padding: 12, display: "grid", gap: 6, textDecoration: "none", color: "inherit" };
              return to ? <Link key={r.hubId} to={to} style={style}>{body}</Link> : <div key="none" style={style}>{body}</div>;
            })}
          </div>
        </>
      )}
    </section>
  );
}

// Profit as a bar from a centre line: right for a profit (mid blue), left for a loss (gold).
function Bar({ value, max }) {
  const w = (Math.abs(value) / max) * 50;
  const loss = value < 0;
  return (
    <div style={{ position: "relative", height: 10, background: BRAND.track, borderRadius: 5 }} aria-hidden>
      <span style={{ position: "absolute", left: "50%", top: -2, width: 1, height: 14, background: BRAND.border }} />
      <span style={{ position: "absolute", top: 0, height: "100%", width: `${w}%`, left: loss ? `${50 - w}%` : "50%", background: loss ? "#d4870f" : "#2e7db5", borderRadius: loss ? "5px 0 0 5px" : "0 5px 5px 0" }} />
    </div>
  );
}
