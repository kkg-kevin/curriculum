import { useState } from "react";
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useQuery } from "@tanstack/react-query";
import { BRAND } from "../../../theme/brand";
import { kshShort, kshSigned, marginText, monthLabel, pnlApi } from "../services/pnlApi";
import { COST_COLOUR, IN_COLOUR, Chips, Profit, box, h2, muted } from "./kit";

// Profit & loss → Trends (phase 3): profit month by month for twelve months — the whole organisation,
// then one small chart per programme (small multiples, so each needs no legend and no extra
// colours). A month's bar is mid blue for a profit, gold for a loss (and the figure says which);
// hovering gives money in, costs and the margin. "Table" shows the same numbers as text.

function Tip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const m = payload[0].payload;
  return (
    <div style={{ background: "#fff", border: `1px solid ${BRAND.border}`, borderRadius: 10, padding: "8px 11px", boxShadow: "0 8px 24px rgba(15,23,42,.12)", fontSize: 12.5, minWidth: 170 }}>
      <div style={{ fontWeight: 900, marginBottom: 4 }}>{monthLabel(label)}</div>
      <Row k="Money in" v={kshSigned(m.moneyIn)} />
      <Row k="Costs" v={kshSigned(m.costs)} />
      <Row k={m.profit < 0 ? "Loss" : "Profit"} v={<Profit value={m.profit} />} />
      <Row k="Margin" v={marginText(m.margin)} />
    </div>
  );
}
const Row = ({ k, v }) => <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 2 }}><span style={{ color: BRAND.muted }}>{k}</span><span style={{ fontWeight: 800 }}>{v}</span></div>;

function ProfitBars({ months, height = 150 }) {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <BarChart data={months} margin={{ top: 6, right: 2, bottom: 0, left: 0 }} barCategoryGap="22%">
          <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={false} tick={{ fontSize: 10.5, fill: BRAND.muted }} interval="preserveStartEnd" minTickGap={8} />
          <YAxis tickFormatter={kshShort} tickLine={false} axisLine={false} tick={{ fontSize: 10.5, fill: BRAND.muted }} width={44} />
          <ReferenceLine y={0} stroke={BRAND.border} />
          <Tooltip cursor={{ fill: `${BRAND.sky}14` }} content={<Tip />} />
          <Bar dataKey="profit" maxBarSize={18} radius={[4, 4, 4, 4]} isAnimationActive={false}>
            {months.map((m) => <Cell key={m.month} fill={m.profit < 0 ? COST_COLOUR : IN_COLOUR} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function MonthsTable({ months }) {
  return (
    <div className="pl-scroll">
      <table className="pl-table">
        <thead><tr><th>Month</th><th className="num">Money in</th><th className="num">Costs</th><th className="num">Profit</th><th className="num">Margin</th></tr></thead>
        <tbody>{months.map((m) => <tr key={m.month}><td>{monthLabel(m.month)}</td><td className="num">{kshSigned(m.moneyIn)}</td><td className="num">{kshSigned(m.costs)}</td><td className="num"><Profit value={m.profit} /></td><td className="num">{m.margin == null ? "–" : `${m.margin}%`}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

// The latest month with money in or costs, and its margin against the month before it that had any.
function latestMove(months) {
  const active = months.filter((m) => m.moneyIn || m.costs);
  const last = active[active.length - 1];
  const before = active[active.length - 2];
  if (!last) return "Nothing in these months";
  if (last.margin == null) return `${monthLabel(last.month)}: costs only`;
  if (!before || before.margin == null) return `${monthLabel(last.month)}: ${last.margin}% margin`;
  const d = Math.round((last.margin - before.margin) * 10) / 10;
  return `${monthLabel(last.month)}: ${last.margin}% margin (${d === 0 ? "same as" : `${Math.abs(d)} points ${d > 0 ? "up on" : "down on"}`} ${monthLabel(before.month)})`;
}

// Best and weakest month, months at a loss — the twelve months at a glance.
function AtAGlance({ months }) {
  const active = months.filter((m) => m.moneyIn || m.costs);
  if (!active.length) return null;
  const best = active.reduce((a, b) => (b.profit > a.profit ? b : a));
  const worst = active.reduce((a, b) => (b.profit < a.profit ? b : a));
  const losses = active.filter((m) => m.profit < 0).length;
  const items = [
    { label: "Best month", value: monthLabel(best.month), sub: kshSigned(best.profit) },
    { label: "Weakest month", value: monthLabel(worst.month), sub: kshSigned(worst.profit) },
    { label: "Months at a loss", value: `${losses} of ${active.length}`, sub: losses ? "with money in or costs" : "none" },
  ];
  return (
    <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))", marginBottom: 12 }}>
      {items.map((x) => (
        <div key={x.label} style={{ padding: "10px 12px", borderRadius: 12, background: BRAND.canvas, border: `1px solid ${BRAND.line}` }}>
          <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".05em", color: BRAND.muted }}>{x.label}</div>
          <div style={{ fontSize: 17, fontWeight: 900, marginTop: 2 }}>{x.value}</div>
          <div style={{ fontSize: 12, color: BRAND.muted }}>{x.sub}</div>
        </div>
      ))}
    </div>
  );
}

export default function TrendsTab({ f }) {
  const [asTable, setAsTable] = useState(false);
  const [only, setOnly] = useState("all");
  const { data, isLoading } = useQuery({ queryKey: ["profit-loss", "trends", f.query], queryFn: () => pnlApi.trends(f.query), enabled: !!f.ready, staleTime: 30e3 });
  if (isLoading || !data) return <p style={muted}>Loading…</p>;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section style={box}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
          <div>
            <h2 style={h2}>Profit each month, the whole organisation</h2>
            <p style={{ ...muted, margin: "3px 0 0" }}>{latestMove(data.overall.months)} · twelve months: {kshSigned(data.overall.profit)}, {marginText(data.overall.margin)}</p>
          </div>
          <button type="button" className="pl-btn" style={{ padding: "6px 10px", minHeight: 32 }} onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>{asTable ? "Charts" : "Table"}</button>
        </div>
        <AtAGlance months={data.overall.months} />
        {asTable ? <MonthsTable months={data.overall.months} /> : <ProfitBars months={data.overall.months} height={220} />}
      </section>
      {data.programmes.length > 1 && (
        <Chips label="Programmes to show" value={only} onChange={setOnly}
          options={[{ key: "all", label: "Every programme" }, { key: "loss", label: "Any month at a loss", count: data.programmes.filter((p) => p.months.some((m) => m.profit < 0)).length }, ...data.programmes.map((p) => ({ key: p.key, label: p.label }))]} />
      )}
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))" }}>
        {data.programmes.filter((p) => only === "all" || p.key === only || (only === "loss" && p.months.some((m) => m.profit < 0))).map((p) => (
          <section key={p.key} style={{ ...box, minWidth: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
              <h2 style={{ ...h2, fontSize: 14 }}>{p.label}</h2>
              <Profit value={p.profit} />
            </div>
            <p style={{ ...muted, margin: "2px 0 8px", fontSize: 12 }}>{latestMove(p.months)}</p>
            {asTable ? <MonthsTable months={p.months} /> : <ProfitBars months={p.months} />}
          </section>
        ))}
      </div>
    </div>
  );
}
