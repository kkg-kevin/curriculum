import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FiPlus, FiTarget, FiTrash2 } from "react-icons/fi";
import { BRAND, card, cardHeading, pill } from "../../../theme/brand";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import { askConfirm } from "../../../components/ui/AskDialog";
import PopUp from "../../affiliates/components/PopUp";
import { QUANTITY_WORD, ksh, kshSigned, pnlApi } from "../services/pnlApi";
import { COST_COLOUR, IN_COLOUR, muted } from "./kit";

// Budgets (phase 3): what a record (a bootcamp run, a hub, a family, a competition, an event) is
// expected to cost and bring in, against what the P&L says happened. Never in the P&L's totals.
// Each line is one kind of cost (an expense category, or teaching pay / mentor pay / partner hubs'
// share / commissions); its actual is everything of that kind on the record.

const input = { boxSizing: "border-box", padding: "8px 10px", borderRadius: 9, border: `1.5px solid ${BRAND.border}`, fontSize: 14, fontFamily: "inherit", color: BRAND.ink, background: "#fff", minHeight: 38, minWidth: 0, width: "100%" };
const btn = { font: "inherit", fontSize: 13, fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", borderRadius: 9, border: `1.5px solid ${BRAND.border}`, background: "#fff", color: BRAND.navy, cursor: "pointer", minHeight: 36, whiteSpace: "nowrap" };
const primary = { ...btn, background: BRAND.navy, borderColor: BRAND.navy, color: "#fff" };
const field = { display: "grid", gap: 5, fontSize: 12.5, fontWeight: 700, color: BRAND.inkSoft, minWidth: 0 };
const newId = () => `l${Math.random().toString(36).slice(2, 9)}`;
export const STATE_PILL = {
  over: { tone: "waiting", label: "Over budget" },
  within: { tone: "good", label: "Within budget" },
  nothing_yet: { tone: "neutral", label: "No costs yet" },
  needs_number: { tone: "neutral", label: "Needs a number" },
};
export const categoryName = (categories, key) => categories?.find((c) => c.key === key)?.label || (key === "uncategorised" ? "No category" : key);

// The lines of a template or a budget, editable. `quantities` (optional) shows what each line comes to.
export function LinesEditor({ lines, onChange, categories, bases, quantities = null, disabled = false }) {
  const set = (i, patch) => onChange(lines.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  const used = new Set(lines.map((l) => l.category));
  const firstFree = categories.find((c) => c.active && !used.has(c.key))?.key || "";
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {lines.map((l, i) => {
        const need = bases[l.basis]?.quantity;
        const q = need && quantities ? quantities[need] : null;
        return (
          <div key={l.id} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", alignItems: "end", padding: 10, borderRadius: 12, border: `1px solid ${BRAND.line}`, background: "#fff" }}>
            <label style={field}>Kind of cost
              <select style={input} disabled={disabled} value={l.category} onChange={(e) => set(i, { category: e.target.value })}>
                {categories.filter((c) => c.active || c.key === l.category).map((c) => <option key={c.key} value={c.key} disabled={c.key !== l.category && used.has(c.key)}>{c.label}</option>)}
              </select>
            </label>
            <label style={field}><span>Name <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span>
              <input style={input} disabled={disabled} value={l.label || ""} onChange={(e) => set(i, { label: e.target.value })} placeholder="e.g. Venue hire" maxLength={120} />
            </label>
            <label style={field}>Worked out
              <select style={input} disabled={disabled} value={l.basis} onChange={(e) => set(i, { basis: e.target.value })}>
                {Object.entries(bases).map(([k, b]) => <option key={k} value={k}>{b.label}</option>)}
              </select>
            </label>
            <label style={field}>Amount (KSh)
              <input style={input} disabled={disabled} type="number" min="0" step="0.01" inputMode="decimal" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} />
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "space-between", minHeight: 38 }}>
              <span style={{ fontSize: 12.5, color: BRAND.muted }}>
                {quantities ? (need ? (q === null || q === undefined ? `Needs the number of ${QUANTITY_WORD[need]}` : `× ${q} ${QUANTITY_WORD[need]} = ${ksh(Number(l.amount || 0) * q)}`) : `= ${ksh(l.amount || 0)}`) : ""}
              </span>
              {!disabled && <button type="button" style={{ ...btn, color: BRAND.danger, borderColor: BRAND.dangerBorder, padding: "6px 9px" }} onClick={() => onChange(lines.filter((_, n) => n !== i))} aria-label="Remove line"><FiTrash2 size={14} /></button>}
            </div>
          </div>
        );
      })}
      {!disabled && (
        <button type="button" style={{ ...btn, justifySelf: "start" }} disabled={!firstFree} onClick={() => onChange([...lines, { id: newId(), category: firstFree, label: "", basis: "fixed", amount: "" }])}>
          <FiPlus size={14} /> Add a line
        </button>
      )}
    </div>
  );
}

function RevenueEditor({ revenue, onChange, disabled }) {
  const r = revenue || { basis: "fixed", amount: "" };
  return (
    <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))" }}>
      <label style={field}><span>Money expected in <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span>
        <input style={input} disabled={disabled} type="number" min="0" step="0.01" inputMode="decimal" value={r.amount ?? ""} onChange={(e) => onChange({ ...r, amount: e.target.value })} placeholder="Leave blank to skip" />
      </label>
      <label style={field}>Worked out
        <select style={input} disabled={disabled} value={r.basis} onChange={(e) => onChange({ ...r, basis: e.target.value })}>
          <option value="fixed">A fixed amount</option><option value="per_learner">Per learner</option>
        </select>
      </label>
    </div>
  );
}

const linesOut = (lines) => lines.map((l) => ({ ...l, amount: Number(l.amount || 0) }));
const revenueOut = (r) => (r && r.amount !== "" && r.amount !== null && r.amount !== undefined ? { basis: r.basis || "fixed", amount: Number(r.amount) } : null);
const errorOf = (err) => err?.response?.data?.message || err?.message || "It couldn't be saved.";

// A programme's template.
export function TemplateEditor({ template, categories, bases, onClose, onSaved }) {
  const [lines, setLines] = useState(template.lines.length ? template.lines : []);
  const [revenue, setRevenue] = useState(template.revenue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try { await pnlApi.saveTemplate(template.programme, { lines: linesOut(lines), revenue: revenueOut(revenue) }); onSaved(); }
    catch (err) { setError(errorOf(err)); } finally { setBusy(false); }
  };
  return (
    <PopUp title={`${template.label}: what one usually costs`} subtitle="New budgets for this programme start from these lines. Changing them doesn't change budgets already set." onClose={onClose} width={860}>
      <div style={{ display: "grid", gap: 14 }}>
        <LinesEditor lines={lines} onChange={setLines} categories={categories} bases={bases} />
        <RevenueEditor revenue={revenue} onChange={setRevenue} />
        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: BRAND.danger }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" style={btn} onClick={onClose}>Cancel</button>
          <button type="button" style={primary} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save template"}</button>
        </div>
      </div>
    </PopUp>
  );
}

// A record's budget, set or changed.
function BudgetEditor({ data, type, id, onClose, onSaved }) {
  const start = data.budget || { lines: data.template.lines, revenue: data.template.revenue, quantities: {}, period: data.defaultPeriod, notes: "" };
  const [lines, setLines] = useState(start.lines.map((l) => ({ ...l, id: l.id || newId() })));
  const [revenue, setRevenue] = useState(start.revenue);
  const [quantities, setQuantities] = useState(start.quantities || {});
  const [period, setPeriod] = useState(start.period || data.defaultPeriod);
  const [notes, setNotes] = useState(start.notes || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const used = { learners: quantities.learners !== undefined && quantities.learners !== "" ? Number(quantities.learners) : data.auto.learners, sessions: quantities.sessions !== undefined && quantities.sessions !== "" ? Number(quantities.sessions) : data.auto.sessions, days: quantities.days !== undefined && quantities.days !== "" ? Number(quantities.days) : data.auto.days };
  const save = async () => {
    setBusy(true); setError("");
    try { await pnlApi.saveBudget(type, id, { lines: linesOut(lines), revenue: revenueOut(revenue), quantities, period, notes }); onSaved(); }
    catch (err) { setError(errorOf(err)); } finally { setBusy(false); }
  };
  return (
    <PopUp title={`Budget: ${data.record.label}`} subtitle={data.budget ? "What it's expected to cost and bring in." : data.template.lines.length ? `Started from the ${data.template.label} template. Change anything for this one.` : "No template for this programme yet: add the lines here (or set a template in Budgets)."} onClose={onClose} width={900}>
      <div style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))" }}>
          {["learners", "sessions", "days"].map((k) => (
            <label key={k} style={field}>Number of {QUANTITY_WORD[k]}
              <input style={input} type="number" min="0" step="1" inputMode="numeric" value={quantities[k] ?? ""} onChange={(e) => setQuantities((q) => ({ ...q, [k]: e.target.value }))}
                placeholder={data.auto[k] === null || data.auto[k] === undefined ? "Type it in" : `${data.auto[k]} (from the record)`} />
            </label>
          ))}
          <label style={field}>Measured over
            <select style={input} value={period} onChange={(e) => setPeriod(e.target.value)}><option value="all">All time</option><option value="year">This calendar year</option></select>
          </label>
        </div>
        <LinesEditor lines={lines} onChange={setLines} categories={data.categories} bases={data.bases} quantities={used} />
        <RevenueEditor revenue={revenue} onChange={setRevenue} />
        <label style={field}><span>Notes <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span><textarea style={{ ...input, minHeight: 60, resize: "vertical" }} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></label>
        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: BRAND.danger }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" style={btn} onClick={onClose}>Cancel</button>
          <button type="button" style={primary} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save budget"}</button>
        </div>
      </div>
    </PopUp>
  );
}

// Planned against actual for one record — on its P&L page.
export function BudgetCard({ type, id }) {
  const { user } = useAuth();
  const canEdit = can(user, "profit-loss", "edit");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const { data, isLoading, isError } = useQuery({ queryKey: ["profit-loss", "budget", type, id], queryFn: () => pnlApi.budget(type, id) });
  if (isLoading) return <section style={{ ...card, padding: 18 }}><p style={muted}>Loading the budget…</p></section>;
  if (isError || !data) return null;
  const refresh = () => { queryClient.invalidateQueries({ queryKey: ["profit-loss"] }); };
  const b = data.budget;
  const c = b?.comparison;
  const remove = async () => {
    if (!(await askConfirm({ title: "Remove the budget?", message: "The record's figures stay; only the budget goes.", confirmLabel: "Remove", tone: "danger" }))) return;
    await pnlApi.deleteBudget(type, id); refresh();
  };
  return (
    <section style={{ ...card, padding: 18, display: "grid", gap: 12 }} aria-label="Budget">
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <h2 style={{ ...cardHeading, fontSize: 12 }}><FiTarget size={13} /> Budget{b ? ` · ${b.periodLabel}` : ""}</h2>
        <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {c && <span style={pill(STATE_PILL[c.state]?.tone || "neutral")}>{STATE_PILL[c.state]?.label}</span>}
          {canEdit && <button type="button" style={b ? btn : primary} onClick={() => setEditing(true)}>{b ? "Change" : "Set a budget"}</button>}
          {canEdit && b && <button type="button" style={{ ...btn, color: BRAND.danger, borderColor: BRAND.dangerBorder }} onClick={remove} aria-label="Remove the budget"><FiTrash2 size={14} /></button>}
        </span>
      </div>
      {!b ? (
        <p style={{ ...muted, margin: 0 }}>No budget yet. {data.template.lines.length ? `The ${data.template.label} template would plan ${ksh(data.preview?.costs.planned || 0)} of costs.` : "Set one to see planned against actual."}</p>
      ) : (
        <>
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))" }}>
            <Fig label="Costs planned" value={ksh(c.costs.planned)} />
            <Fig label="Costs so far" value={ksh(c.costs.actual)} sub={c.costs.used !== null ? `${c.costs.used}% of the budget` : null} />
            {c.moneyIn.planned !== null && <Fig label="Money in planned" value={ksh(c.moneyIn.planned)} sub={`So far ${ksh(c.moneyIn.actual)}`} />}
            {c.profit.planned !== null && <Fig label="Profit planned" value={kshSigned(c.profit.planned)} sub={`So far ${kshSigned(c.profit.actual)}`} />}
          </div>
          <Meter planned={c.costs.planned} actual={c.costs.actual} />
          {c.missing.length > 0 && <p style={{ ...muted, margin: 0, color: BRAND.goldText, fontWeight: 700 }}>Some lines need the number of {c.missing.map((m) => QUANTITY_WORD[m]).join(" and ")}. Change the budget to type it in.</p>}
          <div className="pl-scroll">
            <table className="pl-table">
              <thead><tr><th>Line</th><th className="num">Planned</th><th className="num">So far</th><th className="num">Left / over</th><th>State</th></tr></thead>
              <tbody>
                {c.lines.map((l) => (
                  <tr key={l.id}>
                    <td><div style={{ fontWeight: 800 }}>{l.label || categoryName(data.categories, l.category)}</div><div style={{ fontSize: 12, color: BRAND.muted }}>{categoryName(data.categories, l.category)} · {data.bases[l.basis]?.label}{l.quantity !== null && l.quantity !== undefined ? ` × ${l.quantity}` : ""}</div></td>
                    <td className="num">{l.planned === null ? "–" : ksh(l.planned)}</td>
                    <td className="num">{ksh(l.actual)}</td>
                    <td className="num" style={{ fontWeight: 800, color: l.difference > 0 ? BRAND.goldText : BRAND.navy }}>{l.difference === null ? "–" : l.difference > 0 ? `${ksh(l.difference)} over` : `${ksh(-l.difference)} left`}</td>
                    <td><span style={pill(STATE_PILL[l.state]?.tone || "neutral")}>{STATE_PILL[l.state]?.label}</span></td>
                  </tr>
                ))}
                {c.other.amount > 0 && (
                  <tr>
                    <td><div style={{ fontWeight: 800 }}>Not in the budget</div><div style={{ fontSize: 12, color: BRAND.muted }}>{c.other.categories.map((x) => categoryName(data.categories, x.category)).join(", ")}</div></td>
                    <td className="num">–</td><td className="num">{ksh(c.other.amount)}</td><td className="num" style={{ fontWeight: 800, color: BRAND.goldText }}>{ksh(c.other.amount)} over</td><td><span style={pill("waiting")}>Not planned</span></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {b.notes && <p style={{ ...muted, margin: 0, whiteSpace: "pre-wrap" }}>{b.notes}</p>}
        </>
      )}
      {editing && <BudgetEditor data={data} type={type} id={id} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); refresh(); }} />}
    </section>
  );
}

// Spent against planned as one bar (mid blue within, gold past the budget), with the words beside it.
export function Meter({ planned, actual }) {
  const max = Math.max(planned, actual, 1);
  const within = Math.min(actual, planned);
  const over = Math.max(0, actual - planned);
  return (
    <div style={{ display: "grid", gap: 4 }} aria-label={`${ksh(actual)} spent of ${ksh(planned)} planned`}>
      <div style={{ position: "relative", height: 12, borderRadius: 6, background: BRAND.track, overflow: "hidden" }}>
        <span style={{ position: "absolute", left: 0, top: 0, height: "100%", width: `${(within / max) * 100}%`, background: IN_COLOUR, borderRadius: "6px 0 0 6px" }} />
        {over > 0 && <span style={{ position: "absolute", left: `calc(${(planned / max) * 100}% + 2px)`, top: 0, height: "100%", width: `calc(${(over / max) * 100}% - 2px)`, background: COST_COLOUR, borderRadius: "0 6px 6px 0" }} />}
        {planned > 0 && actual > planned && <span style={{ position: "absolute", left: `${(planned / max) * 100}%`, top: -2, width: 2, height: 16, background: BRAND.ink }} />}
      </div>
      <span style={{ fontSize: 12, color: BRAND.muted }}>{actual > planned ? `${ksh(actual - planned)} over the budget` : `${ksh(planned - actual)} of the budget left`}</span>
    </div>
  );
}

const Fig = ({ label, value, sub }) => (
  <div style={{ minWidth: 0 }}>
    <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".05em", color: BRAND.muted }}>{label}</div>
    <div style={{ fontSize: 18, fontWeight: 900, marginTop: 3, fontVariantNumeric: "tabular-nums" }}>{value}</div>
    {sub && <div style={{ fontSize: 12, color: BRAND.muted, marginTop: 2 }}>{sub}</div>}
  </div>
);
