import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FiCamera, FiCheck, FiEdit2, FiPaperclip, FiPlus, FiRepeat, FiSearch, FiStopCircle, FiTrash2 } from "react-icons/fi";
import { BRAND, pill } from "../../../theme/brand";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import { askConfirm } from "../../../components/ui/AskDialog";
import PopUp from "../../affiliates/components/PopUp";
import LinkPicker from "../../expenses/components/LinkPicker";
import { ProofFile } from "../../expenses/components/ui";
import { HistoryButton } from "../../activity/components/RecordStamp";
import { FREQUENCIES, PAY_METHODS, PLACEABLE, ksh, pnlApi, prettyDay } from "../services/pnlApi";
import { Chips, SearchBox, box, h2, monthTitle, muted } from "./kit";

// Profit & loss → Costs (phase 2): what the organisation pays directly — rent, salaries, venue hire,
// internet — that nobody claims back, and the costs that repeat. Each cost counts on its record, else
// the whole programme chosen, else its category's default (Settings), else Not linked.

const field = { display: "grid", gap: 5, fontSize: 12.5, fontWeight: 700, color: BRAND.inkSoft, minWidth: 0 };
const input = { width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 9, border: `1.5px solid ${BRAND.border}`, fontSize: 14, fontFamily: "inherit", color: BRAND.ink, background: "#fff", minWidth: 0, minHeight: 40 };
const btn = { font: "inherit", fontSize: 13, fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", borderRadius: 9, border: `1.5px solid ${BRAND.border}`, background: "#fff", color: BRAND.navy, cursor: "pointer", minHeight: 36, whiteSpace: "nowrap" };
const primary = { ...btn, background: BRAND.navy, borderColor: BRAND.navy, color: "#fff" };
const grid2 = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" };
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const programmeName = (key) => PLACEABLE.find((p) => p.key === key)?.label || null;
const errorOf = (err, fallback) => err?.response?.data?.message || err?.message || fallback;

// Where a cost counts, in words.
function countsUnder(cost, categories, linkTypes) {
  if (cost.linkType === "general") return "Overheads · general work";
  if (cost.linkType) return `${linkTypes.find((t) => t.key === cost.linkType)?.label || "Record"} · ${cost.linkLabel || "a record"}`;
  if (cost.programme) return programmeName(cost.programme);
  const fallback = categories.find((c) => c.key === cost.category)?.programme;
  return fallback ? `${programmeName(fallback)} (its category)` : null;
}

export default function CostsTab({ range }) {
  const { user } = useAuth();
  const canCreate = can(user, "profit-loss", "create");
  const canEdit = can(user, "profit-loss", "edit");
  const canDelete = can(user, "profit-loss", "delete");
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [form, setForm] = useState(null); // { kind: "cost" | "schedule", item }
  const [paying, setPaying] = useState(null);
  const settings = useQuery({ queryKey: ["profit-loss", "settings"], queryFn: pnlApi.settings, staleTime: 60e3 });
  const types = useQuery({ queryKey: ["profit-loss", "link-types"], queryFn: pnlApi.linkTypes, staleTime: 10 * 60e3 });
  const costs = useQuery({ queryKey: ["profit-loss", "costs", range], queryFn: () => pnlApi.costs({ ...range }), enabled: !!range?.from });
  const schedules = useQuery({ queryKey: ["profit-loss", "schedules"], queryFn: pnlApi.schedules });
  const categories = settings.data?.categories || [];
  const linkTypes = types.data || [];
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["profit-loss"] });

  // ?cost=<id> (from a P&L line) opens that cost.
  const costParam = params.get("cost");
  useEffect(() => {
    if (!costParam) return;
    pnlApi.cost(costParam).then((c) => setForm({ kind: "cost", item: c })).catch(() => {});
  }, [costParam]);
  const closeForm = () => {
    setForm(null);
    if (costParam) { const next = new URLSearchParams(params); next.delete("cost"); setParams(next, { replace: true }); }
  };

  const everyCost = costs.data?.costs || [];
  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return everyCost.filter((c) => !status || c.status === status).filter((c) => words.every((w) => `${c.number} ${c.title} ${c.vendor || ""} ${c.linkLabel || ""}`.toLowerCase().includes(w)));
  }, [everyCost, q, status]);
  const t = costs.data?.totals;
  // The rows by month (newest first), each with what was paid and what's still to pay.
  const months = useMemo(() => {
    const out = [];
    for (const c of rows) {
      const key = String(c.spentOn).slice(0, 7);
      let m = out[out.length - 1];
      if (!m || m.key !== key) { m = { key, rows: [], paid: 0, toPay: 0 }; out.push(m); }
      m.rows.push(c);
      if (c.status === "paid") m.paid += c.amount; else m.toPay += c.amount;
    }
    return out;
  }, [rows]);
  const monthHead = (m) => (
    <div className="pl-month"><span>{monthTitle(m.key)}</span><span style={{ fontWeight: 700, color: BRAND.muted }}>{m.rows.length} · paid {ksh(m.paid)}{m.toPay ? ` · to pay ${ksh(m.toPay)}` : ""}</span></div>
  );

  const remove = async (c) => {
    const ok = await askConfirm({ title: `Delete ${c.number}?`, message: c.scheduleId ? `"${c.title}" on ${prettyDay(c.spentOn)} goes, and its regular cost won't make it again.` : `"${c.title}" (${ksh(c.amount)}) goes from Profit & loss.`, confirmLabel: "Delete", tone: "danger" });
    if (!ok) return;
    await pnlApi.deleteCost(c.id);
    refresh();
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section style={{ ...box, padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "16px 18px 10px", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between" }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={h2}>Costs paid directly</h2>
            <p style={{ ...muted, margin: "3px 0 0", maxWidth: 640 }}>Rent, salaries, venue hire, internet: money the organisation pays itself, that nobody claims back. Claims people send in stay in Expenses.</p>
          </div>
          {canCreate && <button type="button" style={primary} onClick={() => setForm({ kind: "cost", item: null })}><FiPlus size={15} /> Add a cost</button>}
        </div>
        <div style={{ padding: "0 18px 12px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Chips label="Show" value={status} onChange={setStatus} options={[
            { key: "", label: "All", count: everyCost.length },
            { key: "to_pay", label: "To pay", count: everyCost.filter((c) => c.status === "to_pay").length },
            { key: "paid", label: "Paid", count: everyCost.filter((c) => c.status === "paid").length },
          ]} />
          <SearchBox value={q} onChange={setQ} placeholder="Search costs" />
          {t && <span style={{ ...muted, marginLeft: "auto" }}>{t.count} in this period · paid {ksh(t.paid)}{t.toPay ? ` · to pay ${ksh(t.toPay)}` : ""}</span>}
        </div>
        {costs.isLoading ? <p style={{ ...muted, padding: 16 }}>Loading…</p> : !rows.length ? (
          <p style={{ ...muted, padding: "8px 18px 18px", margin: 0 }}>No costs in this period{status ? " like that" : ""}. {canCreate ? "Add one, or set up a regular cost below." : ""}</p>
        ) : (
          <>
            <div className="pl-scroll pl-wide">
              <table className="pl-table">
                <thead><tr><th>Date</th><th>Cost</th><th>Counts under</th><th className="num">Amount</th><th>State</th><th aria-label="Actions" /></tr></thead>
                <tbody>{months.flatMap((m) => [<tr key={`m-${m.key}`}><td colSpan={6} style={{ padding: 0 }}>{monthHead(m)}</td></tr>, ...m.rows.map((c) => {
                  const under = countsUnder(c, categories, linkTypes);
                  return (
                    <tr key={c.id}>
                      <td style={{ whiteSpace: "nowrap", color: BRAND.muted }}>{prettyDay(c.spentOn)}</td>
                      <td style={{ minWidth: 200 }}>
                        <div style={{ fontWeight: 800 }}>{c.title}</div>
                        <div style={{ fontSize: 12, color: BRAND.muted }}>{[c.number, categories.find((x) => x.key === c.category)?.label, c.vendor, c.schedule ? FREQUENCIES[c.schedule.frequency] : null].filter(Boolean).join(" · ")}{c.files?.length ? <> · <FiPaperclip size={11} /> {c.files.length}</> : null}</div>
                      </td>
                      <td style={{ color: under ? BRAND.inkSoft : BRAND.goldText, fontWeight: under ? 500 : 700 }}>{under || "Not linked"}</td>
                      <td className="num" style={{ fontWeight: 800 }}>{ksh(c.amount)}</td>
                      <td>{c.status === "paid" ? <span style={pill("good")}>Paid {prettyDay(c.paidOn)}</span> : <span style={pill("waiting")}>To pay</span>}</td>
                      <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                        <RowActions c={c} canEdit={canEdit} canDelete={canDelete} onPay={() => setPaying(c)} onEdit={() => setForm({ kind: "cost", item: c })} onDelete={() => remove(c)} />
                      </td>
                    </tr>
                  );
                })])}</tbody>
              </table>
            </div>
            <div className="pl-cards" style={{ padding: 10 }}>
              {months.flatMap((m) => [<div key={`m-${m.key}`} style={{ margin: "0 -10px" }}>{monthHead(m)}</div>, ...m.rows.map((c) => (
                <div key={c.id} style={{ border: `1px solid ${BRAND.line}`, borderRadius: 12, padding: 12, display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <strong style={{ minWidth: 0, overflowWrap: "anywhere" }}>{c.title}</strong>
                    <strong style={{ whiteSpace: "nowrap" }}>{ksh(c.amount)}</strong>
                  </div>
                  <div style={{ fontSize: 12.5, color: BRAND.muted }}>{prettyDay(c.spentOn)} · {c.number}{c.vendor ? ` · ${c.vendor}` : ""}</div>
                  <div style={{ fontSize: 12.5, color: BRAND.inkSoft }}>{countsUnder(c, categories, linkTypes) || "Not linked"}</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    {c.status === "paid" ? <span style={pill("good")}>Paid</span> : <span style={pill("waiting")}>To pay</span>}
                    <span style={{ flex: 1 }} />
                    <RowActions c={c} canEdit={canEdit} canDelete={canDelete} onPay={() => setPaying(c)} onEdit={() => setForm({ kind: "cost", item: c })} onDelete={() => remove(c)} />
                  </div>
                </div>
              ))])}
            </div>
          </>
        )}
      </section>

      <Schedules schedules={schedules} categories={categories} linkTypes={linkTypes} canCreate={canCreate} canEdit={canEdit} canDelete={canDelete}
        onAdd={() => setForm({ kind: "schedule", item: null })} onEdit={(s) => setForm({ kind: "schedule", item: s })} refresh={refresh} />

      {form && <CostForm kind={form.kind} item={form.item} categories={categories} linkTypes={linkTypes} readOnly={form.item ? !canEdit : !canCreate} onClose={closeForm} onSaved={() => { closeForm(); refresh(); }} />}
      {paying && <PayForm cost={paying} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); refresh(); }} />}
    </div>
  );
}

function RowActions({ c, canEdit, canDelete, onPay, onEdit, onDelete }) {
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
      {canEdit && c.status === "to_pay" && <button type="button" style={btn} onClick={onPay}><FiCheck size={14} /> Mark paid</button>}
      <button type="button" style={btn} onClick={onEdit} aria-label={`Open ${c.number}`}><FiEdit2 size={14} />{canEdit ? "" : " Open"}</button>
      {canDelete && <button type="button" style={{ ...btn, color: BRAND.danger, borderColor: BRAND.dangerBorder }} onClick={onDelete} aria-label={`Delete ${c.number}`}><FiTrash2 size={14} /></button>}
      <HistoryButton type="org_costs" id={c.id} label={c.number} iconOnly />
    </span>
  );
}

// The regular costs: each with how often, the next date and what it has made so far.
function Schedules({ schedules, categories, linkTypes, canCreate, canEdit, canDelete, onAdd, onEdit, refresh }) {
  const list = schedules.data || [];
  const stop = async (s) => {
    if (!(await askConfirm({ title: `Stop "${s.title}"?`, message: "Nothing more is added from today. The costs it already added stay.", confirmLabel: "Stop it" }))) return;
    await pnlApi.stopSchedule(s.id); refresh();
  };
  const remove = async (s) => {
    if (!(await askConfirm({ title: `Delete "${s.title}"?`, message: `The regular cost goes. The ${s.made} ${s.made === 1 ? "cost" : "costs"} it already added stay (delete those one by one).`, confirmLabel: "Delete", tone: "danger" }))) return;
    await pnlApi.deleteSchedule(s.id); refresh();
  };
  return (
    <section style={box}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ ...h2, display: "flex", alignItems: "center", gap: 7 }}><FiRepeat size={15} /> Regular costs</h2>
          <p style={{ ...muted, margin: "3px 0 0", maxWidth: 640 }}>Costs that repeat, like rent or a salary. Each one is added on its date, as paid or to pay. A first date in the past adds the costs since then.</p>
        </div>
        {canCreate && <button type="button" style={btn} onClick={onAdd}><FiPlus size={15} /> Add a regular cost</button>}
      </div>
      {schedules.isLoading ? <p style={muted}>Loading…</p> : !list.length ? <p style={{ ...muted, margin: 0 }}>No regular costs yet.</p> : (
        <div style={{ display: "grid", gap: 8 }}>
          {list.map((s) => (
            <div key={s.id} style={{ border: `1px solid ${BRAND.line}`, borderRadius: 12, padding: 12, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", opacity: s.active ? 1 : 0.7 }}>
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <div style={{ fontWeight: 800, overflowWrap: "anywhere" }}>{s.title} {!s.active && <span style={pill("neutral")}>Stopped</span>}</div>
                <div style={{ fontSize: 12.5, color: BRAND.muted, marginTop: 2 }}>
                  {ksh(s.amount)} · {s.frequencyLabel} from {prettyDay(s.startOn)}{s.endOn ? ` to ${prettyDay(s.endOn)}` : ""} · {s.markPaid ? "added as paid" : "added as to pay"}
                </div>
                <div style={{ fontSize: 12.5, color: BRAND.inkSoft, marginTop: 2 }}>
                  {countsUnder(s, categories, linkTypes) || "Not linked"} · added {s.made} so far ({ksh(s.madeTotal)})
                </div>
                {s.nextOn && <span style={{ ...pill("info"), marginTop: 6 }}>Next: {prettyDay(s.nextOn)}</span>}
              </div>
              <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                {canEdit && <button type="button" style={btn} onClick={() => onEdit(s)}><FiEdit2 size={14} /> Change</button>}
                {canEdit && s.active && <button type="button" style={btn} onClick={() => stop(s)}><FiStopCircle size={14} /> Stop</button>}
                {canDelete && <button type="button" style={{ ...btn, color: BRAND.danger, borderColor: BRAND.dangerBorder }} onClick={() => remove(s)} aria-label={`Delete ${s.title}`}><FiTrash2 size={14} /></button>}
                <HistoryButton type="org_cost_schedules" id={s.id} label={s.title} iconOnly />
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Adding or changing a cost (kind "cost") or a regular cost (kind "schedule").
function CostForm({ kind, item, categories, linkTypes, readOnly, onClose, onSaved }) {
  const schedule = kind === "schedule";
  const [v, setV] = useState(() => ({
    title: item?.title || "", amount: item?.amount ?? "", category: item?.category || "", vendor: item?.vendor || "", notes: item?.notes || "",
    spentOn: item?.spentOn || today(), status: item?.status || "paid", paidOn: item?.paidOn || "", paymentMethod: item?.paymentMethod || "", paymentReference: item?.paymentReference || "",
    frequency: item?.frequency || "monthly", startOn: item?.startOn || today(), endOn: item?.endOn || "", markPaid: item ? item.markPaid !== false : true,
    linkType: item?.linkType || null, linkId: item?.linkId || null, linkLabel: item?.linkLabel || null, programme: item?.programme || "",
  }));
  const [mode, setMode] = useState(item?.linkType ? "record" : item?.programme ? "programme" : "category");
  const [files, setFiles] = useState(item?.files || []);
  const [removed, setRemoved] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const set = (patch) => setV((x) => ({ ...x, ...patch }));
  const fallback = categories.find((c) => c.key === v.category)?.programme;
  const activeCategories = categories.filter((c) => c.active || c.key === v.category);

  const upload = async (list) => {
    setUploading(true); setError("");
    try {
      for (const file of [...list]) {
        const saved = await pnlApi.uploadProof(file);
        setFiles((x) => [...x, { ...saved, isNew: true }]);
      }
    } catch (err) { setError(errorOf(err, "The file couldn't be added.")); } finally { setUploading(false); }
  };

  const save = async () => {
    setBusy(true); setError("");
    const body = {
      title: v.title, amount: Number(v.amount), category: v.category || null, vendor: v.vendor, notes: v.notes, paymentMethod: v.paymentMethod || null,
      linkType: mode === "record" ? v.linkType : null, linkId: mode === "record" ? v.linkId : null, programme: mode === "programme" ? v.programme || null : null,
      ...(schedule
        ? { frequency: v.frequency, startOn: v.startOn, endOn: v.endOn || null, markPaid: v.markPaid }
        : { spentOn: v.spentOn, status: v.status, paidOn: v.status === "paid" ? v.paidOn || v.spentOn : null, paymentReference: v.paymentReference, fileIds: files.filter((f) => f.isNew).map((f) => f.id), removeFileIds: removed }),
    };
    try {
      if (schedule) await (item ? pnlApi.updateSchedule(item.id, { ...body, active: item.active !== false }) : pnlApi.createSchedule(body));
      else await (item ? pnlApi.updateCost(item.id, body) : pnlApi.createCost(body));
      onSaved();
    } catch (err) { setError(errorOf(err, "It couldn't be saved.")); } finally { setBusy(false); }
  };

  const title = schedule ? (item ? `Change "${item.title}"` : "Add a regular cost") : item ? `${item.number} · ${item.title}` : "Add a cost";
  const subtitle = schedule
    ? (item ? "Changes apply to the costs it adds from now on. Costs already added stay as they are." : "Added on each date, from the first date on.")
    : item?.scheduleId ? `Added by the regular cost "${item.schedule?.title || item.title}". Changing it here changes only this one.` : "Money the organisation paid (or has to pay) itself.";

  return (
    <PopUp title={title} subtitle={subtitle} onClose={onClose} width={700}>
      <fieldset disabled={readOnly || busy} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 14, minWidth: 0 }}>
        <label style={field}>What it was<input style={input} value={v.title} onChange={(e) => set({ title: e.target.value })} placeholder={schedule ? "e.g. Office rent" : "e.g. Venue hire for the showcase"} maxLength={200} /></label>
        <div style={grid2}>
          <label style={field}>Amount (KSh)<input style={input} type="number" inputMode="decimal" min="0" step="0.01" value={v.amount} onChange={(e) => set({ amount: e.target.value })} /></label>
          <label style={field}>Category
            <select style={input} value={v.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">No category</option>
              {activeCategories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>
        </div>
        <label style={field}><span>Paid to <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span><input style={input} value={v.vendor} onChange={(e) => set({ vendor: e.target.value })} placeholder="e.g. Thika Gateway Plaza" maxLength={200} /></label>

        {schedule ? (
          <>
            <div style={grid2}>
              <label style={field}>How often
                <select style={input} value={v.frequency} onChange={(e) => set({ frequency: e.target.value })}>{Object.entries(FREQUENCIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              </label>
              <label style={field}>First date<input style={input} type="date" value={v.startOn} onChange={(e) => set({ startOn: e.target.value })} /></label>
              <label style={field}><span>Last date <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span><input style={input} type="date" value={v.endOn} onChange={(e) => set({ endOn: e.target.value })} /></label>
            </div>
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5, color: BRAND.inkSoft }}>
              <input type="checkbox" checked={v.markPaid} onChange={(e) => set({ markPaid: e.target.checked })} style={{ width: 18, height: 18, marginTop: 1 }} />
              <span>Add each one as paid on its date (a standing order). Untick to add them as "to pay" and mark each one paid yourself.</span>
            </label>
          </>
        ) : (
          <>
            <div style={grid2}>
              <label style={field}>Date spent<input style={input} type="date" value={v.spentOn} max={today()} onChange={(e) => set({ spentOn: e.target.value })} /></label>
              <label style={field}>Paid yet?
                <select style={input} value={v.status} onChange={(e) => set({ status: e.target.value })}><option value="paid">Paid</option><option value="to_pay">Still to pay</option></select>
              </label>
            </div>
            {v.status === "paid" && (
              <div style={grid2}>
                <label style={field}>Day paid<input style={input} type="date" value={v.paidOn || v.spentOn} max={today()} onChange={(e) => set({ paidOn: e.target.value })} /></label>
                <label style={field}>How
                  <select style={input} value={v.paymentMethod} onChange={(e) => set({ paymentMethod: e.target.value })}><option value="">Not said</option>{Object.entries(PAY_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                </label>
                <label style={field}><span>Reference <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span><input style={input} value={v.paymentReference} onChange={(e) => set({ paymentReference: e.target.value })} placeholder="M-Pesa code, bank ref" maxLength={120} /></label>
              </div>
            )}
          </>
        )}

        <div style={{ display: "grid", gap: 8, padding: 12, borderRadius: 12, background: BRAND.canvas, border: `1px solid ${BRAND.line}` }}>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: BRAND.inkSoft }}>Where it counts in Profit & loss</span>
          <div className="pl-seg" role="group" aria-label="Where it counts" style={{ justifySelf: "start", flexWrap: "wrap" }}>
            {[["record", "One record"], ["programme", "A whole programme"], ["category", "Its category"]].map(([k, l]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}
          </div>
          {mode === "record" && <LinkPicker types={linkTypes} value={{ linkType: v.linkType, linkId: v.linkId, linkLabel: v.linkLabel }} onChange={(x) => set(x)} idPrefix={`cost-${item?.id || "new"}`} context="cost" />}
          {mode === "programme" && (
            <select style={input} aria-label="Programme" value={v.programme} onChange={(e) => set({ programme: e.target.value })}>
              <option value="">Choose a programme…</option>
              {PLACEABLE.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          )}
          {mode === "category" && <p style={{ ...muted, margin: 0 }}>{fallback ? `Counts under ${programmeName(fallback)}, as its category says (Settings).` : v.category ? "Its category has no programme yet, so it shows under Not linked. Set one in Settings, or choose here." : "With no category it shows under Not linked."}</p>}
        </div>

        <label style={field}><span>Notes <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span><textarea style={{ ...input, minHeight: 70, resize: "vertical" }} value={v.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={2000} /></label>

        {!schedule && (
          <div style={{ display: "grid", gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: BRAND.inkSoft }}>Proof <span style={{ fontWeight: 500, color: BRAND.muted }}>(receipt photo or PDF, optional)</span></span>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {files.map((f) => (
                <ProofFile key={f.id} file={f} loadBlob={pnlApi.fileBlob} removed={removed.includes(f.id)}
                  onRemove={readOnly ? undefined : () => (f.isNew ? setFiles((x) => x.filter((y) => y.id !== f.id)) : setRemoved((r) => (r.includes(f.id) ? r.filter((id) => id !== f.id) : [...r, f.id])))} />
              ))}
            </div>
            {!readOnly && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" style={btn} disabled={uploading} onClick={() => fileRef.current?.click()}><FiPaperclip size={14} /> {uploading ? "Adding…" : "Add a file"}</button>
                <button type="button" style={btn} disabled={uploading} onClick={() => cameraRef.current?.click()}><FiCamera size={14} /> Take photo</button>
                <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
              </div>
            )}
          </div>
        )}
      </fieldset>
      {error && <p role="alert" style={{ margin: "12px 0 0", fontSize: 13, color: BRAND.danger }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 16 }}>
        <button type="button" style={btn} onClick={onClose}>{readOnly ? "Close" : "Cancel"}</button>
        {!readOnly && <button type="button" style={primary} disabled={busy || uploading} onClick={save}>{busy ? "Saving…" : item ? "Save changes" : schedule ? "Add regular cost" : "Add cost"}</button>}
      </div>
    </PopUp>
  );
}

function PayForm({ cost, onClose, onSaved }) {
  const [v, setV] = useState({ paidOn: today(), paymentMethod: cost.paymentMethod || "", paymentReference: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try { await pnlApi.markPaid(cost.id, { ...v, paymentMethod: v.paymentMethod || null }); onSaved(); }
    catch (err) { setError(errorOf(err, "It couldn't be saved.")); } finally { setBusy(false); }
  };
  return (
    <PopUp title={`Mark ${cost.number} paid`} subtitle={`${cost.title} · ${ksh(cost.amount)}`} onClose={onClose} width={520}>
      <div style={{ display: "grid", gap: 12 }}>
        <label style={field}>Day paid<input style={input} type="date" value={v.paidOn} max={today()} onChange={(e) => setV({ ...v, paidOn: e.target.value })} /></label>
        <label style={field}>How<select style={input} value={v.paymentMethod} onChange={(e) => setV({ ...v, paymentMethod: e.target.value })}><option value="">Not said</option>{Object.entries(PAY_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label style={field}><span>Reference <span style={{ fontWeight: 500, color: BRAND.muted }}>(optional)</span></span><input style={input} value={v.paymentReference} onChange={(e) => setV({ ...v, paymentReference: e.target.value })} maxLength={120} /></label>
        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: BRAND.danger }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" style={btn} onClick={onClose}>Cancel</button>
          <button type="button" style={primary} disabled={busy} onClick={save}>{busy ? "Saving…" : "Mark paid"}</button>
        </div>
      </div>
    </PopUp>
  );
}
