import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiUserPlus, FiShield, FiRepeat, FiSearch, FiCheck, FiAlertTriangle } from "react-icons/fi";
import { Modal, Label } from "../../components/Modal";
import { askConfirm } from "../../../../components/ui/AskDialog";
import { useAdminCandidates, useAdminsQuery, useCreateAdmin, usePromoteAdmin, useRemoveAdmin, useReassignOwner } from "../hooks/useAdmins";
import { learningHubApi } from "../../../learning-hubs/services/learningHubApi";
import { curriculumApi } from "../../../curriculum/services/curriculumApi";
import { courseApi } from "../../../courses/services/courseApi";
import { assessmentApi } from "../../../assessments/services/assessmentApi";

// Settings → People & sharing → Admins (2 Dec 2026, server admin-tools/admins.service.js). Every
// admin of the organisation runs the whole workspace with the same rights. Add one from someone who
// already signs in here (a staff member, an educator, a supervisor — one login kept) or as a new
// login; take admin rights away and they go back to what they were before.

const emptyForm = { name: "", email: "", password: "" };
const ENTITY_TYPES = [
  { value: "hub", label: "Learning Hub", fetcher: learningHubApi.getAll },
  { value: "curriculum", label: "Curriculum", fetcher: curriculumApi.getAll },
  { value: "course", label: "Course", fetcher: courseApi.getAll },
  { value: "assessment", label: "Assessment", fetcher: assessmentApi.getAll },
];
const C = { navy: "#25476a", ink: "#0F2645", text: "#374151", muted: "#6B7280", faint: "#9CA3AF", line: "#E5E7EB", tint: "#EAF6FD", tintText: "#1F6F9E", gold: "#FFF5E1", goldText: "#7A4F00", goldBorder: "#FDD89A" };
const day = (v) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null);
const initials = (name) => String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
const Tag = ({ children, tone = "blue" }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 800, background: tone === "gold" ? C.gold : tone === "grey" ? "#F3F4F6" : C.tint, color: tone === "gold" ? C.goldText : tone === "grey" ? "#4B5563" : C.tintText, whiteSpace: "nowrap" }}>{children}</span>
);
function Avatar({ photo, name }) {
  return photo
    ? <img src={photo} alt="" style={{ width: 40, height: 40, borderRadius: 999, objectFit: "cover", flexShrink: 0 }} />
    : <span aria-hidden style={{ width: 40, height: 40, borderRadius: 999, display: "grid", placeItems: "center", flexShrink: 0, background: C.tint, color: C.navy, fontWeight: 900, fontSize: 14 }}>{initials(name)}</span>;
}

export default function AdminsPanel() {
  const { data, isLoading } = useAdminsQuery();
  const admins = data?.admins || [];
  const [adding, setAdding] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const { mutateAsync: removeAdmin } = useRemoveAdmin();

  const remove = async (a) => {
    const back = a.madeAdmin?.was?.length ? `They go back to being ${a.madeAdmin.was.join(" and ").toLowerCase()}.` : a.alsoSignsInAs.length ? `They stay ${a.alsoSignsInAs.join(" and ").toLowerCase()}.` : "They had no other role, so their login is switched off until you give them one.";
    const ok = await askConfirm({ title: `Take away ${a.name || a.email}'s admin rights?`, message: `They'll no longer see or change the workspace as an admin. ${back} Nothing they made is deleted.`, confirmLabel: "Take away admin rights", tone: "danger" });
    if (ok) await removeAdmin(a.id).catch(() => {});
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16, gap: 12, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.ink }}>Admins</h2>
          <p style={{ margin: "3px 0 0", fontSize: 12.5, color: C.muted, maxWidth: 560, lineHeight: 1.6 }}>
            Every admin runs the whole workspace with the same rights: they can see, add, change and delete everything. Make someone who already signs in here an admin (a staff member, an educator, a supervisor), or add someone new.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="stg-btn-secondary" onClick={() => setReassignOpen(true)}>
            <FiRepeat size={14} strokeWidth={2.2} /> Move to Another Admin
          </button>
          <button type="button" className="stg-btn-primary" onClick={() => setAdding(true)}>
            <FiUserPlus size={14} strokeWidth={2.2} /> Add admin
          </button>
        </div>
      </div>

      {isLoading ? <p style={{ fontSize: 13, color: C.faint }}>Loading…</p> : (
        <div style={{ display: "grid", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 800, color: C.faint, textTransform: "uppercase", letterSpacing: ".06em" }}>{admins.length} {admins.length === 1 ? "admin" : "admins"}</p>
          {admins.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "12px 14px", borderRadius: 12, border: `1.5px solid ${C.line}`, background: "#fff" }}>
              <Avatar photo={a.photo} name={a.name} />
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <strong style={{ fontSize: 14, color: C.ink, overflowWrap: "anywhere" }}>{a.name || a.email}</strong>
                  {a.you && <Tag>You</Tag>}
                  {a.founding && <Tag tone="grey">Founding admin</Tag>}
                  {a.alsoSignsInAs.map((r) => <Tag key={r} tone="grey">Also {r.toLowerCase()}</Tag>)}
                  {a.deactivated && <Tag tone="gold">Switched off</Tag>}
                </div>
                <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2, overflowWrap: "anywhere" }}>{a.email}{a.jobTitle ? ` · ${a.jobTitle}` : ""}</div>
                <div style={{ fontSize: 12, color: C.faint, marginTop: 2 }}>
                  {a.madeAdmin ? `Made admin ${day(a.madeAdmin.at)}${a.madeAdmin.by ? ` by ${a.madeAdmin.by}` : ""}${a.madeAdmin.was.length ? ` (was ${a.madeAdmin.was.join(", ").toLowerCase()})` : ""}` : `Added ${day(a.addedAt)}`}
                  {" · "}{a.lastSignIn ? `last signed in ${day(a.lastSignIn)}` : "hasn't signed in yet"}
                </div>
              </div>
              {a.canRemove && <button type="button" className="stg-btn-secondary" onClick={() => remove(a)}>Take away admin rights</button>}
            </div>
          ))}
          <p style={{ margin: 0, fontSize: 12, color: C.faint, lineHeight: 1.6 }}>You can't take away your own admin rights or the founding admin's (every record of the organisation is filed under their account), and there's always at least one admin.</p>
        </div>
      )}

      {adding && <AddAdmin onClose={() => setAdding(false)} />}
      {reassignOpen && <MoveToAnotherAdmin onClose={() => setReassignOpen(false)} />}
    </div>
  );
}

// Add an admin: someone who already signs in here (the default), or a new login.
function AddAdmin({ onClose }) {
  const [mode, setMode] = useState("existing");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const candidates = useAdminCandidates(mode === "existing");
  const { mutateAsync: promote, isPending: promoting } = usePromoteAdmin();
  const { mutateAsync: createAdmin, isPending: creating } = useCreateAdmin();
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (candidates.data || []).filter((p) => words.every((w) => `${p.name} ${p.email} ${p.roles.join(" ")}`.toLowerCase().includes(w)));
  }, [candidates.data, q]);

  const makeAdmin = async () => {
    if (!picked) return;
    const ok = await askConfirm({
      title: `Make ${picked.name} an admin?`,
      message: `They'll be able to see, add, change and delete everything in the workspace, with the same rights as you. They keep their login and password${picked.keeps.length ? ` and can still sign in as ${picked.keeps.join(" and ").toLowerCase()}` : ""}.${picked.ends.length ? ` Their ${picked.ends.join(" and ").toLowerCase()} role ends (an admin does all of that).` : ""}`,
      confirmLabel: "Make admin",
    });
    if (!ok) return;
    try { await promote(picked.id); onClose(); } catch { /* toast shown */ }
  };

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const create = async () => {
    const next = {};
    if (!form.name.trim()) next.name = "Name is required";
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = "Enter a valid email address";
    if (form.password.length < 8) next.password = "Password must be at least 8 characters";
    setErrors(next);
    if (Object.keys(next).length) return;
    try { await createAdmin(form); onClose(); } catch (err) { setErrors({ email: err.response?.data?.message || err.message || "They couldn't be added" }); }
  };

  return (
    <Modal
      title="Add admin"
      subtitle="They join your organisation and can see, add, change and delete everything you can."
      onClose={onClose}
      width={640}
      footer={(
        <>
          <button type="button" className="stg-btn-secondary" onClick={onClose}>Cancel</button>
          {mode === "existing"
            ? <button type="button" className="stg-btn-primary" disabled={!picked || !!picked.blocker || promoting} onClick={makeAdmin}>{promoting ? "Making admin…" : picked ? `Make ${picked.name.split(" ")[0]} an admin` : "Choose someone"}</button>
            : <button type="button" className="stg-btn-primary" disabled={creating} onClick={create}>{creating ? "Creating…" : "Create admin"}</button>}
        </>
      )}
    >
      <div role="group" aria-label="Who" style={{ display: "inline-flex", border: `1.5px solid ${C.line}`, borderRadius: 10, overflow: "hidden", marginBottom: 14 }}>
        {[["existing", "Someone already here"], ["new", "Someone new"]].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}
            style={{ font: "inherit", fontSize: 13, fontWeight: 800, padding: "8px 14px", border: 0, cursor: "pointer", background: mode === k ? C.navy : "#fff", color: mode === k ? "#fff" : C.muted, minHeight: 38 }}>{l}</button>
        ))}
      </div>

      {mode === "existing" ? (
        <div style={{ display: "grid", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 12.5, color: C.muted, lineHeight: 1.6 }}>Staff, educators and supervisors who sign in here. They keep their one login and password.</p>
          <label style={{ position: "relative" }}>
            <FiSearch size={14} color={C.faint} aria-hidden style={{ position: "absolute", left: 11, top: 13 }} />
            <input className="stg-input" style={{ paddingLeft: 32 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or role" aria-label="Search people" />
          </label>
          <div role="listbox" aria-label="People" style={{ display: "grid", gap: 6, maxHeight: 340, overflowY: "auto", paddingRight: 2 }}>
            {candidates.isLoading ? <p style={{ fontSize: 13, color: C.faint }}>Loading…</p> : !list.length ? (
              <p style={{ fontSize: 13, color: C.faint }}>{(candidates.data || []).length ? "Nobody matches." : "Nobody here yet who could be made an admin: add staff or educators first, or add someone new."}</p>
            ) : list.map((p) => {
              const on = picked?.id === p.id;
              return (
                <button key={p.id} type="button" role="option" aria-selected={on} onClick={() => setPicked(p)}
                  style={{ font: "inherit", textAlign: "left", display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", borderRadius: 12, cursor: "pointer", border: `1.5px solid ${on ? C.navy : C.line}`, background: on ? C.tint : "#fff" }}>
                  <Avatar photo={p.photo} name={p.name} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <strong style={{ fontSize: 13.5, color: C.ink }}>{p.name}</strong>
                      {p.roles.map((r) => <Tag key={r} tone="grey">{r}</Tag>)}
                    </span>
                    <span style={{ display: "block", fontSize: 12.5, color: C.muted, overflowWrap: "anywhere" }}>{p.email}{p.jobTitle ? ` · ${p.jobTitle}` : ""}</span>
                    {on && !p.blocker && (p.keeps.length > 0 || p.ends.length > 0) && (
                      <span style={{ display: "block", fontSize: 12, color: C.text, marginTop: 4 }}>
                        {p.keeps.length ? `Keeps: ${p.keeps.join(", ")}` : ""}{p.keeps.length && p.ends.length ? " · " : ""}{p.ends.length ? `Ends: ${p.ends.join(", ")} (an admin does all of that)` : ""}
                      </span>
                    )}
                    {p.blocker && (
                      <span style={{ display: "flex", gap: 6, alignItems: "flex-start", fontSize: 12, color: C.goldText, fontWeight: 700, marginTop: 4 }}>
                        <FiAlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{p.blocker} <Link to="/supervisors" style={{ color: C.navy }}>Open Supervisors</Link></span>
                      </span>
                    )}
                  </span>
                  {on && !p.blocker && <FiCheck size={18} color={C.navy} style={{ flexShrink: 0 }} />}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <p style={{ margin: 0, fontSize: 12.5, color: C.muted, lineHeight: 1.6 }}>A new login for someone who doesn't sign in here yet. If their email already signs in, choose them under "Someone already here".</p>
          <div>
            <Label>Name</Label>
            <input className="stg-input" value={form.name} onChange={set("name")} placeholder="Full name" />
            {errors.name && <p style={{ margin: "5px 0 0", fontSize: 12, color: "#DC2626" }}>{errors.name}</p>}
          </div>
          <div>
            <Label>Email</Label>
            <input className="stg-input" type="email" value={form.email} onChange={set("email")} placeholder="admin@example.com" />
            {errors.email && <p style={{ margin: "5px 0 0", fontSize: 12, color: "#DC2626" }}>{errors.email}</p>}
          </div>
          <div>
            <Label>Password</Label>
            <input className="stg-input" type="password" value={form.password} onChange={set("password")} placeholder="At least 8 characters" />
            {errors.password && <p style={{ margin: "5px 0 0", fontSize: 12, color: "#DC2626" }}>{errors.password}</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}

function MoveToAnotherAdmin({ onClose }) {
  const [entityType, setEntityType] = useState("hub");
  const [entityId, setEntityId] = useState("");
  const [targetEmail, setTargetEmail] = useState("");
  const { mutate: reassignOwner, isPending: isReassigning } = useReassignOwner();
  const activeEntity = ENTITY_TYPES.find((e) => e.value === entityType);
  const { data: entityList, isLoading: entityListLoading } = useQuery({
    queryKey: ["admins-reassign", entityType],
    queryFn: () => activeEntity.fetcher(),
  });
  const entityOptions = entityList?.data || [];
  const submit = () => {
    if (!entityId || !targetEmail) return;
    reassignOwner({ entityType, entityId, targetAdminEmail: targetEmail }, { onSuccess: onClose });
  };
  return (
    <Modal
      title="Move to Another Admin"
      subtitle="Give one of your hubs, curricula, courses or assessments to a different admin."
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="stg-btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="stg-btn-primary" disabled={isReassigning || !entityId || !targetEmail} onClick={submit}>{isReassigning ? "Moving…" : "Move"}</button>
        </>
      )}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <Label>Type</Label>
          <select className="stg-input" value={entityType} onChange={(e) => { setEntityType(e.target.value); setEntityId(""); }}>
            {ENTITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div>
          <Label>{activeEntity.label}</Label>
          <select className="stg-input" value={entityId} onChange={(e) => setEntityId(e.target.value)} disabled={entityListLoading}>
            <option value="">{entityListLoading ? "Loading…" : `Select a ${activeEntity.label.toLowerCase()}`}</option>
            {entityOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {!entityListLoading && entityOptions.length === 0 && <p style={{ margin: "5px 0 0", fontSize: 12, color: C.faint }}>You have no {activeEntity.label.toLowerCase()}s to move.</p>}
        </div>
        <div>
          <Label>Move to (admin's email)</Label>
          <input className="stg-input" type="email" value={targetEmail} onChange={(e) => setTargetEmail(e.target.value)} placeholder="admin@example.com" />
        </div>
      </div>
    </Modal>
  );
}
