import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FiArrowDownRight, FiArrowUpRight, FiCalendar, FiDownload, FiExternalLink, FiSearch, FiX } from "react-icons/fi";
import { HelpTip, NAV_CSS } from "./nav";
import { BRAND, FONT, card } from "../../../theme/brand";
import { BASIS, KIND_LABELS, PERIODS, kshSigned, pnlApi, prettyDay, sourcePath } from "../services/pnlApi";

// Shared parts of the Profit & loss screens: the filters (kept in the address, so a programme or a
// record opens with the same period), money cells, the lines table.

// Chart colours (validated with the dataviz palette checks: lightness band, chroma, colour-blind
// separation): money in = the system's mid blue, costs = a deeper gold. Text never wears them.
export const IN_COLOUR = "#2e7db5";
export const COST_COLOUR = "#d4870f";

export const PNL_CSS = `
.pl { font-family: ${FONT}; color: ${BRAND.ink}; display: grid; gap: 16px; min-width: 0; }
.pl * { box-sizing: border-box; }
.pl-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.pl-two { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
.pl-two > * { min-width: 0; }
@media (min-width: 1100px) { .pl-two { grid-template-columns: minmax(0, 1.7fr) minmax(300px, 1fr); align-items: start; } }
.pl-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.pl-table th { text-align: left; font-size: 11px; font-weight: 800; color: ${BRAND.muted}; text-transform: uppercase; letter-spacing: .05em; padding: 10px 12px; border-bottom: 1px solid ${BRAND.line}; white-space: nowrap; }
.pl-table td { padding: 11px 12px; border-bottom: 1px solid ${BRAND.line}; vertical-align: top; }
.pl-table th.num, .pl-table td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pl-table tr.click { cursor: pointer; }
.pl-table tr.click:hover td { background: ${BRAND.canvas}; }
.pl-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.pl-cards { display: none; }
@media (max-width: 720px) {
  .pl-wide { display: none; }
  .pl-cards { display: grid; gap: 8px; }
}
.pl-input { font: inherit; font-size: 13.5px; padding: 8px 10px; border: 1.5px solid ${BRAND.border}; border-radius: 10px; background: #fff; color: ${BRAND.ink}; min-height: 38px; }
@media (max-width: 640px) { .pl-input { font-size: 16px; } }
.pl-seg { display: inline-flex; border: 1.5px solid ${BRAND.border}; border-radius: 10px; overflow: hidden; background: #fff; }
.pl-seg button { font: inherit; font-size: 13px; font-weight: 800; padding: 8px 14px; border: 0; background: transparent; color: ${BRAND.muted}; cursor: pointer; min-height: 38px; }
.pl-seg button[aria-pressed="true"] { background: ${BRAND.navy}; color: #fff; }
.pl-btn { font: inherit; font-size: 13px; font-weight: 800; display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 10px; border: 1.5px solid ${BRAND.border}; background: #fff; color: ${BRAND.navy}; cursor: pointer; text-decoration: none; min-height: 38px; }
.pl-btn:hover { border-color: ${BRAND.skyBorder}; background: ${BRAND.skyTint}; }
`;
export function PnlStyles() { return <style>{PNL_CSS + NAV_CSS + TOOLS_CSS}</style>; }

export const box = { ...card, padding: 18 };
export const h2 = { margin: 0, fontSize: 15, fontWeight: 900, color: BRAND.ink };
export const muted = { fontSize: 12.5, color: BRAND.muted, lineHeight: 1.5 };

// The filters, from and to the address: period (or from / to), basis, hubId.
export function usePnlFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => ({
    period: params.get("period") || (params.get("from") && params.get("to") ? "custom" : "month"),
    from: params.get("from") || "",
    to: params.get("to") || "",
    basis: params.get("basis") === "cash" ? "cash" : "earned",
    hubId: params.get("hubId") || "",
  }), [params]);
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    if (next.get("period") && next.get("period") !== "custom") { next.delete("from"); next.delete("to"); }
    if (next.get("period") === "month") next.delete("period");
    if (next.get("basis") === "earned") next.delete("basis");
    setParams(next, { replace: true });
  };
  // What goes to the API, and the part of the address the next page keeps.
  const query = filters.period === "custom" ? { from: filters.from, to: filters.to, basis: filters.basis, hubId: filters.hubId } : { period: filters.period, basis: filters.basis, hubId: filters.hubId };
  const keep = new URLSearchParams(Object.entries({ period: filters.period === "custom" ? "" : filters.period === "month" ? "" : filters.period, from: filters.period === "custom" ? filters.from : "", to: filters.period === "custom" ? filters.to : "", basis: filters.basis === "cash" ? "cash" : "", hubId: filters.hubId }).filter(([, v]) => v)).toString();
  return { filters, set, query, keep: keep ? `?${keep}` : "", ready: filters.period !== "custom" || (filters.from && filters.to) };
}

// The filters. `mode` "full" (period, Earned / Cash, hub, spreadsheet) or "period" (a tab only the
// dates apply to). `range` ({ from, to, allTime } from the server) puts the dates in words.
export function Filters({ f, hubs = [], exportParams, mode = "full", range = null }) {
  const { filters, set } = f;
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const blob = await pnlApi.exportCsv(exportParams || f.query);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `profit-and-loss.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally { setBusy(false); }
  };
  const hubName = hubs.find((h) => h.id === filters.hubId)?.name;
  const words = range ? (range.allTime ? `All time, up to ${prettyDay(range.to)}` : `${prettyDay(range.from)} – ${prettyDay(range.to)}`) : null;
  return (
    <div style={{ ...card, padding: 12, display: "grid", gap: 8 }} role="group" aria-label="Filters">
      <div className="pl-row">
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 800, color: BRAND.muted }}>
          <FiCalendar size={14} aria-hidden />
          <select className="pl-input" aria-label="Period" value={filters.period} onChange={(e) => set({ period: e.target.value, ...(e.target.value === "custom" ? { from: filters.from || new Date().toISOString().slice(0, 8) + "01", to: filters.to || new Date().toISOString().slice(0, 10) } : {}) })}>
            {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
        {filters.period === "custom" && (
          <>
            <input className="pl-input" type="date" aria-label="From" value={filters.from} onChange={(e) => set({ period: "custom", from: e.target.value })} />
            <span style={muted}>to</span>
            <input className="pl-input" type="date" aria-label="To" value={filters.to} onChange={(e) => set({ period: "custom", to: e.target.value })} />
          </>
        )}
        {mode === "full" && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 800, color: BRAND.muted }}>Count money</span>
            <span className="pl-seg" role="group" aria-label="Count money">
              {Object.entries(BASIS).map(([key, b]) => (
                <button key={key} type="button" aria-pressed={filters.basis === key} onClick={() => set({ basis: key })}>{key === "earned" ? "When owed" : "When paid"}</button>
              ))}
            </span>
            <HelpTip term="basis" label="Owed or paid: what's the difference?" />
          </span>
        )}
        {mode === "full" && hubs.length > 1 && (
          <select className="pl-input" aria-label="Hub" value={filters.hubId} onChange={(e) => set({ hubId: e.target.value })} style={{ maxWidth: 240 }}>
            <option value="">Every hub</option>
            {hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        )}
        <span style={{ flex: 1 }} />
        {mode === "full" && <button type="button" className="pl-btn" onClick={download} disabled={busy}><FiDownload size={14} /> {busy ? "Preparing…" : "Spreadsheet"}</button>}
      </div>
      {(words || hubName) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 12.5, color: BRAND.muted }}>
          {words && <span>{words}{mode === "full" ? ` · ${filters.basis === "cash" ? "money when it was paid (Cash view)" : "money when it was owed (Earned view)"}` : ""}</span>}
          {hubName && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 6px 3px 10px", borderRadius: 999, background: BRAND.skyTint, color: BRAND.skyText, fontWeight: 800 }}>
              Only {hubName}
              <button type="button" onClick={() => set({ hubId: "" })} aria-label="Show every hub" style={{ all: "unset", cursor: "pointer", display: "grid", placeItems: "center", width: 20, height: 20, borderRadius: 999 }}><FiX size={12} /></button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// Profit in navy, a loss in red (the only red here — money going out of the organisation).
export function Profit({ value, strong = false }) {
  const loss = Number(value) < 0;
  return <span style={{ fontWeight: strong ? 900 : 800, color: loss ? BRAND.danger : BRAND.navy, fontVariantNumeric: "tabular-nums" }}>{kshSigned(value)}</span>;
}

// "Up 12% on the period before" — compared on the same figure.
export function Change({ now, before, invert = false }) {
  if (!before) return null;
  if ((before < 0) !== (now < 0) || before < 0) {
    const diff = now - before;
    if (!diff) return <span>Same as the period before</span>;
    const good = invert ? diff < 0 : diff > 0;
    const Icon = diff > 0 ? FiArrowUpRight : FiArrowDownRight;
    return <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: good ? BRAND.mid : BRAND.goldText, fontWeight: 800 }}><Icon size={13} /> {kshSigned(Math.abs(diff))} {good ? "better" : "worse"} than the period before</span>;
  }
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  if (!Number.isFinite(pct) || pct === 0) return <span>Same as the period before</span>;
  const up = pct > 0;
  const good = invert ? !up : up;
  const Icon = up ? FiArrowUpRight : FiArrowDownRight;
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: good ? BRAND.mid : BRAND.goldText, fontWeight: 800 }}><Icon size={13} /> {Math.abs(pct)}% {up ? "up" : "down"} on the period before</span>;
}

// Every line behind a figure, newest first. `showRecord` adds the record column.
export function LinesTable({ lines = [], showRecord = false, empty = "Nothing in this period." }) {
  if (!lines.length) return <p style={{ ...muted, margin: 0, padding: 16 }}>{empty}</p>;
  const sign = (l) => (l.side === "in" ? Number(l.amount) : -Number(l.amount));
  return (
    <>
      <div className="pl-scroll pl-wide">
        <table className="pl-table">
          <thead><tr><th>Date</th><th>What</th><th>Details</th>{showRecord && <th>For</th>}<th className="num">Amount</th></tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const to = sourcePath(l.source);
              return (
                <tr key={`${l.source?.type}:${l.source?.id}:${l.source?.itemId || ""}:${l.kind}:${i}`}>
                  <td style={{ whiteSpace: "nowrap", color: BRAND.muted }}>{prettyDay(l.date)}</td>
                  <td>
                    <div style={{ fontWeight: 800 }}>{to ? <Link to={to} style={{ color: BRAND.navy, textDecoration: "none" }}>{l.title} <FiExternalLink size={11} /></Link> : l.title}</div>
                    <div style={{ fontSize: 12, color: BRAND.muted }}>{KIND_LABELS[l.kind] || l.kind}</div>
                  </td>
                  <td style={{ color: BRAND.inkSoft, minWidth: 180 }}>{l.sub}</td>
                  {showRecord && <td style={{ color: BRAND.inkSoft }}>{l.recordLabel || "Not one record"}</td>}
                  <td className="num" style={{ fontWeight: 800, color: sign(l) < 0 ? BRAND.inkSoft : BRAND.navy }}>{sign(l) < 0 ? "−" : "+"} {kshSigned(Math.abs(sign(l)))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="pl-cards" style={{ padding: 10 }}>
        {lines.map((l, i) => {
          const to = sourcePath(l.source);
          const v = sign(l);
          return (
            <div key={`c${i}`} style={{ border: `1px solid ${BRAND.line}`, borderRadius: 12, padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <span style={{ fontWeight: 800, minWidth: 0, overflowWrap: "anywhere" }}>{to ? <Link to={to} style={{ color: BRAND.navy, textDecoration: "none" }}>{l.title}</Link> : l.title}</span>
                <span style={{ fontWeight: 900, color: v < 0 ? BRAND.inkSoft : BRAND.navy, whiteSpace: "nowrap" }}>{v < 0 ? "−" : "+"} {kshSigned(Math.abs(v))}</span>
              </div>
              <div style={{ fontSize: 12, color: BRAND.muted, marginTop: 3 }}>{prettyDay(l.date)} · {KIND_LABELS[l.kind] || l.kind}{showRecord && l.recordLabel ? ` · ${l.recordLabel}` : ""}</div>
              {l.sub && <div style={{ fontSize: 12.5, color: BRAND.inkSoft, marginTop: 4, overflowWrap: "anywhere" }}>{l.sub}</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

// Costs by kind as bars of one colour (one series — no legend; the heading names it).
export function CostKinds({ kinds = [], onPick }) {
  const total = kinds.reduce((s, k) => s + k.amount, 0);
  const max = Math.max(1, ...kinds.map((k) => k.amount));
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {kinds.map((k) => (
        <button key={k.key} type="button" onClick={() => onPick?.(k.key)} disabled={!k.amount || !onPick}
          style={{ all: "unset", cursor: k.amount && onPick ? "pointer" : "default", display: "grid", gap: 5 }} aria-label={`${k.label}: ${kshSigned(k.amount)}`}>
          <span style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}>
            <span style={{ fontWeight: 700, color: k.amount ? BRAND.ink : BRAND.faint }}>{k.label}</span>
            <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums", color: k.amount ? BRAND.ink : BRAND.faint }}>{kshSigned(k.amount)}{total > 0 && k.amount > 0 ? <span style={{ color: BRAND.muted, fontWeight: 600 }}> · {Math.round((k.amount / total) * 100)}%</span> : null}</span>
          </span>
          <span style={{ height: 8, borderRadius: 4, background: BRAND.track, overflow: "hidden" }}>
            <span style={{ display: "block", height: "100%", width: `${(k.amount / max) * 100}%`, background: COST_COLOUR, borderRadius: 4 }} />
          </span>
        </button>
      ))}
    </div>
  );
}

// ---- Small tools the tabs share (UX pass, 2 Dec 2026) ------------------------------------------------

export const TOOLS_CSS = `
.pl-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.pl-chip { font: inherit; font-size: 12.5px; font-weight: 800; display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; min-height: 34px; border-radius: 999px; border: 1.5px solid ${BRAND.border}; background: #fff; color: ${BRAND.inkSoft}; cursor: pointer; }
.pl-chip:hover { border-color: ${BRAND.skyBorder}; }
.pl-chip[aria-pressed="true"] { background: ${BRAND.navy}; border-color: ${BRAND.navy}; color: #fff; }
.pl-chip .n { font-size: 11px; font-weight: 900; padding: 1px 6px; border-radius: 999px; background: ${BRAND.canvas}; color: ${BRAND.muted}; }
.pl-chip[aria-pressed="true"] .n { background: rgba(255,255,255,.2); color: #fff; }
.pl-tools { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.pl-search { position: relative; flex: 1 1 200px; max-width: 320px; min-width: 0; }
.pl-search input { width: 100%; box-sizing: border-box; padding-left: 32px; }
.pl-chev { color: ${BRAND.faint}; text-align: right; width: 24px; }
tr.click:hover .pl-chev { color: ${BRAND.mid}; }
.pl-total td { font-weight: 900; border-top: 2px solid ${BRAND.border}; background: ${BRAND.canvas}; }
.pl-month { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; padding: 10px 14px; background: ${BRAND.canvas}; border-top: 1px solid ${BRAND.line}; border-bottom: 1px solid ${BRAND.line}; font-size: 12.5px; font-weight: 900; color: ${BRAND.inkSoft}; }
`;

// Filter chips: [{ key, label, count }]. `value` the chosen key.
export function Chips({ options, value, onChange, label }) {
  return (
    <div className="pl-chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className="pl-chip" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}{o.count !== undefined && <span className="n">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = "Search" }) {
  return (
    <label className="pl-search">
      <FiSearch size={14} color={BRAND.muted} aria-hidden style={{ position: "absolute", left: 11, top: 12 }} />
      <input className="pl-input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </label>
  );
}

export function SortBy({ value, onChange, options }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 800, color: BRAND.muted }}>
      Sort
      <select className="pl-input" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Sort by">
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </label>
  );
}

// Rows sorted the usual ways: biggest money, best profit, biggest loss first, name.
export const SORTS = [
  { key: "money", label: "Most money" },
  { key: "profit", label: "Most profit" },
  { key: "loss", label: "Biggest loss first" },
  { key: "name", label: "Name" },
];
export function sortRows(rows, by, nameOf) {
  const out = [...rows];
  if (by === "profit") out.sort((a, b) => b.profit - a.profit);
  else if (by === "loss") out.sort((a, b) => a.profit - b.profit);
  else if (by === "name") out.sort((a, b) => String(nameOf(a) || "").localeCompare(String(nameOf(b) || "")));
  else out.sort((a, b) => (b.moneyIn + b.costs) - (a.moneyIn + a.costs));
  return out;
}

// A thin bar: a share of the largest value (one colour, the number beside it carries the meaning).
export function ShareBar({ value, max, colour = IN_COLOUR, label }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span style={{ display: "block", height: 6, borderRadius: 3, background: BRAND.track, overflow: "hidden", minWidth: 60 }} aria-label={label} role={label ? "img" : undefined}>
      <span style={{ display: "block", height: "100%", width: `${w}%`, background: colour, borderRadius: 3 }} />
    </span>
  );
}

const MONTH_FMT = { month: "long", year: "numeric", timeZone: "UTC" };
export const monthTitle = (day) => new Date(`${String(day).slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", MONTH_FMT);
