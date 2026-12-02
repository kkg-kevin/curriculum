import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BRAND } from "../../../theme/brand";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import { PLACEABLE, SHARE_TARGETS, pnlApi } from "../services/pnlApi";
import { box, h2, muted } from "./kit";

// Profit & loss → Settings (phase 2): where each expense category counts when nobody linked the cost
// (an expense line or a cost paid directly), and how the Overheads programme is shared out.

const input = { boxSizing: "border-box", padding: "8px 10px", borderRadius: 9, border: `1.5px solid ${BRAND.border}`, fontSize: 14, fontFamily: "inherit", color: BRAND.ink, background: "#fff", minHeight: 38, maxWidth: "100%" };
const primary = { font: "inherit", fontSize: 13.5, fontWeight: 800, padding: "9px 16px", borderRadius: 10, border: `1.5px solid ${BRAND.navy}`, background: BRAND.navy, color: "#fff", cursor: "pointer", minHeight: 38 };
const SPLITS = [
  { key: "none", label: "Don't share them", help: "Overheads stay a programme of their own; each programme shows its profit before overheads." },
  { key: "revenue", label: "By money in", help: "Each programme carries overheads in proportion to the money it brought in during the period." },
  { key: "percent", label: "Fixed shares", help: "You say what share each programme carries. Whatever the shares leave stays with Overheads." },
];

export default function SettingsTab() {
  const { user } = useAuth();
  const canEdit = can(user, "profit-loss", "edit");
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["profit-loss", "settings"], queryFn: pnlApi.settings });
  const [map, setMap] = useState({});
  const [split, setSplit] = useState({ method: "none", percents: {} });
  const [alertPercent, setAlertPercent] = useState(10);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    if (!data) return;
    setMap(data.categoryProgrammes || {});
    setSplit(data.overheadSplit || { method: "none", percents: {} });
    setAlertPercent(data.budgetAlertPercent ?? 10);
  }, [data]);
  const total = Object.values(split.percents || {}).reduce((s, v) => s + (Number(v) || 0), 0);
  // Unsaved changes: what's on screen against what was loaded.
  const clean = (m) => JSON.stringify(Object.fromEntries(Object.entries(m || {}).filter(([, v]) => v).sort()));
  const cleanSplit = (x) => JSON.stringify({ method: x?.method || "none", percents: Object.fromEntries(Object.entries(x?.percents || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]).sort()) });
  const dirty = !!data && (clean(map) !== clean(data.categoryProgrammes) || cleanSplit(split) !== cleanSplit(data.overheadSplit) || Number(alertPercent) !== Number(data.budgetAlertPercent ?? 10));
  // How many lines with no link each category default would move (all time).
  const unlinked = useQuery({ queryKey: ["profit-loss", "lines", "unlinked-all"], queryFn: () => pnlApi.lines({ period: "all", programme: "unlinked" }), staleTime: 60e3 });
  const waitingOf = (key) => (unlinked.data?.lines || []).filter((l) => l.source?.type !== "invoice" && l.category === key).length;
  const reset = () => { setMap(data.categoryProgrammes || {}); setSplit(data.overheadSplit || { method: "none", percents: {} }); setAlertPercent(data.budgetAlertPercent ?? 10); setMessage(null); };

  const save = async () => {
    setBusy(true); setMessage(null);
    try {
      await pnlApi.saveSettings({ budgetAlertPercent: Number(alertPercent) || 0, categoryProgrammes: map, overheadSplit: { method: split.method, percents: Object.fromEntries(Object.entries(split.percents || {}).map(([k, v]) => [k, Number(v) || 0])) } });
      queryClient.invalidateQueries({ queryKey: ["profit-loss"] });
      setMessage({ ok: true, text: "Saved. The figures use it straight away." });
    } catch (err) {
      setMessage({ ok: false, text: err?.response?.data?.message || "It couldn't be saved." });
    } finally { setBusy(false); }
  };

  if (isLoading) return <p style={muted}>Loading…</p>;
  const categories = (data?.categories || []).filter((c) => c.active || map[c.key]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section style={box}>
        <h2 style={h2}>Where each category counts</h2>
        <p style={{ ...muted, margin: "3px 0 12px", maxWidth: 720 }}>When an expense or a cost paid directly isn't linked to anything, it counts under its category's programme here, instead of "Not linked". A link on the expense or cost itself always wins. The categories themselves are set in <Link to="/expenses?tab=settings" style={{ color: BRAND.mid, fontWeight: 700 }}>Expenses → Settings</Link>.</p>
        <div style={{ display: "grid", gap: 8 }}>
          {categories.map((c) => (
            <div key={c.key} style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${BRAND.line}` }}>
              <span style={{ fontWeight: 700, fontSize: 14, flex: "1 1 200px", minWidth: 0 }}>
                {c.label}{!c.active && <span style={{ color: BRAND.muted, fontWeight: 500 }}> (switched off)</span>}
                {waitingOf(c.key) > 0 && <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: BRAND.goldText }}>{waitingOf(c.key)} {waitingOf(c.key) === 1 ? "line" : "lines"} not linked would count here</span>}
              </span>
              <select style={{ ...input, flex: "0 1 300px", width: 300 }} aria-label={`${c.label} counts under`} disabled={!canEdit} value={map[c.key] || ""} onChange={(e) => setMap((m) => ({ ...m, [c.key]: e.target.value || undefined }))}>
                <option value="">Not linked (until someone links it)</option>
                {PLACEABLE.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </div>
          ))}
        </div>
      </section>

      <section style={box}>
        <h2 style={h2}>Sharing overheads</h2>
        <p style={{ ...muted, margin: "3px 0 12px", maxWidth: 720 }}>Overheads are costs for the whole organisation: rent, salaries of the central team, QA and check-ins, general work. Sharing them shows what each programme makes after carrying its part. Totals don't change.</p>
        <div style={{ display: "grid", gap: 8 }} role="radiogroup" aria-label="How overheads are shared">
          {SPLITS.map((s) => (
            <label key={s.key} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 12, borderRadius: 12, border: `1.5px solid ${split.method === s.key ? BRAND.skyBorder : BRAND.line}`, background: split.method === s.key ? BRAND.skyTint : "#fff", cursor: canEdit ? "pointer" : "default" }}>
              <input type="radio" name="split" checked={split.method === s.key} disabled={!canEdit} onChange={() => setSplit((x) => ({ ...x, method: s.key }))} style={{ width: 18, height: 18, marginTop: 2 }} />
              <span><span style={{ fontWeight: 800, fontSize: 14 }}>{s.label}</span><span style={{ display: "block", ...muted }}>{s.help}</span></span>
            </label>
          ))}
        </div>
        {split.method === "percent" && (
          <div style={{ marginTop: 14, display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 230px), 1fr))" }}>
            {SHARE_TARGETS.map((p) => (
              <label key={p.key} style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "space-between", fontSize: 13.5, fontWeight: 700, color: BRAND.inkSoft, padding: "6px 0" }}>
                {p.label}
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <input style={{ ...input, width: 80, textAlign: "right" }} type="number" min="0" max="100" step="1" inputMode="decimal" disabled={!canEdit}
                    value={split.percents?.[p.key] ?? ""} onChange={(e) => setSplit((x) => ({ ...x, percents: { ...x.percents, [p.key]: e.target.value } }))} aria-label={`${p.label} share`} />%
                </span>
              </label>
            ))}
            <p style={{ ...muted, gridColumn: "1 / -1", margin: 0, color: total > 100 ? BRAND.danger : BRAND.muted, fontWeight: 700 }}>
              {Math.round(total * 10) / 10}% shared{total < 100 ? ` · ${Math.round((100 - total) * 10) / 10}% stays with Overheads` : total > 100 ? " · can't be more than 100%" : ""}
            </p>
          </div>
        )}
      </section>

      <section style={box}>
        <h2 style={h2}>Budgets</h2>
        <p style={{ ...muted, margin: "3px 0 12px", maxWidth: 720 }}>The admins get a notice once when a record's costs pass its budget by this much (and again only after it has come back under). 0 = never.</p>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700, color: BRAND.inkSoft }}>
          Tell us when a budget is over by
          <input style={{ ...input, width: 90, textAlign: "right" }} type="number" min="0" max="500" step="1" inputMode="numeric" disabled={!canEdit} value={alertPercent} onChange={(e) => setAlertPercent(e.target.value)} aria-label="Over-budget warning, percent" />%
        </label>
      </section>

      {canEdit && (
        // Stays at the bottom of the screen while there are changes to save.
        <div style={{ position: "sticky", bottom: 12, zIndex: 5, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "10px 14px", borderRadius: 14, background: dirty ? BRAND.navyDeep : "#fff", border: `1.5px solid ${dirty ? BRAND.navyDeep : BRAND.border}`, boxShadow: dirty ? "0 10px 28px rgba(15,23,42,.22)" : "none" }}>
          <span role="status" style={{ flex: "1 1 200px", fontSize: 13, fontWeight: 700, color: dirty ? "#fff" : message?.ok ? BRAND.mid : message ? BRAND.danger : BRAND.muted }}>
            {dirty ? "You have changes that aren't saved yet." : message ? message.text : "Everything is saved."}
          </span>
          {dirty && <button type="button" onClick={reset} style={{ ...primary, background: "transparent", borderColor: "rgba(255,255,255,.5)" }}>Undo changes</button>}
          <button type="button" style={{ ...primary, ...(dirty ? { background: BRAND.gold, borderColor: BRAND.gold, color: BRAND.navyDeep } : {}) }} disabled={busy || !dirty || (split.method === "percent" && total > 100)} onClick={save}>{busy ? "Saving…" : "Save settings"}</button>
          {dirty && message && !message.ok && <span style={{ width: "100%", fontSize: 12.5, color: "#FECACA" }}>{message.text}</span>}
        </div>
      )}
    </div>
  );
}
