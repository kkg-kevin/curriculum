import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BRAND } from "../../../theme/brand";
import { kshShort, kshSigned, monthLabel } from "../services/pnlApi";
import { COST_COLOUR, IN_COLOUR, Profit, box, h2, muted } from "./kit";

// Money in against costs, month by month for twelve months (one axis — both in KES). Legend always
// shown; hovering a month gives both figures and the profit; "Table" shows the same numbers as text
// (the gold sits below 3:1 against white, so the numbers must be readable without it).

function Tip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div style={{ background: "#fff", border: `1px solid ${BRAND.border}`, borderRadius: 10, padding: "10px 12px", boxShadow: "0 8px 24px rgba(15,23,42,.12)", fontSize: 12.5, minWidth: 180 }}>
      <div style={{ fontWeight: 900, marginBottom: 6 }}>{monthLabel(label)}</div>
      <Row colour={IN_COLOUR} label="Money in" value={kshSigned(row.moneyIn)} />
      <Row colour={COST_COLOUR} label="Costs" value={kshSigned(row.costs)} />
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 6, paddingTop: 6, borderTop: `1px solid ${BRAND.line}` }}>
        <span style={{ fontWeight: 800 }}>Profit</span><Profit value={row.profit} />
      </div>
    </div>
  );
}
const Row = ({ colour, label, value }) => (
  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginTop: 3 }}>
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: BRAND.inkSoft }}><span style={{ width: 10, height: 10, borderRadius: 3, background: colour }} />{label}</span>
    <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{value}</span>
  </div>
);

export default function MonthChart({ months = [] }) {
  const [asTable, setAsTable] = useState(false);
  const empty = months.every((m) => !m.moneyIn && !m.costs);
  return (
    <section style={box} aria-label="Money in and costs by month">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <div>
          <h2 style={h2}>Money in and costs, month by month</h2>
          <p style={{ ...muted, margin: "3px 0 0" }}>The twelve months up to the end of the period.</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <Legend colour={IN_COLOUR} label="Money in" />
          <Legend colour={COST_COLOUR} label="Costs" />
          <button type="button" className="pl-btn" style={{ padding: "6px 10px", minHeight: 32 }} onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>{asTable ? "Chart" : "Table"}</button>
        </div>
      </div>
      {empty ? (
        <p style={{ ...muted, margin: 0, padding: "30px 0", textAlign: "center" }}>No money in or costs in these twelve months.</p>
      ) : asTable ? (
        <div className="pl-scroll">
          <table className="pl-table">
            <thead><tr><th>Month</th><th className="num">Money in</th><th className="num">Costs</th><th className="num">Profit</th></tr></thead>
            <tbody>{months.map((m) => (
              <tr key={m.month}><td>{monthLabel(m.month)}</td><td className="num">{kshSigned(m.moneyIn)}</td><td className="num">{kshSigned(m.costs)}</td><td className="num"><Profit value={m.profit} /></td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ width: "100%", height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={months} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={BRAND.line} />
              <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: BRAND.muted }} interval="preserveStartEnd" minTickGap={6} />
              <YAxis tickFormatter={kshShort} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: BRAND.muted }} width={48} />
              <Tooltip cursor={{ fill: `${BRAND.sky}14` }} content={<Tip />} />
              <Bar dataKey="moneyIn" name="Money in" fill={IN_COLOUR} radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
              <Bar dataKey="costs" name="Costs" fill={COST_COLOUR} radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

const Legend = ({ colour, label }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, color: BRAND.inkSoft }}>
    <span style={{ width: 12, height: 12, borderRadius: 3, background: colour }} />{label}
  </span>
);
