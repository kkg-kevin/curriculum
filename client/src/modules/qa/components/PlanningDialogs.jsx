import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { FiAlertCircle, FiCheck } from "react-icons/fi";
import { useQaMutation, useQaReviewers, useQaTemplates, qaErrorText } from "../hooks/useQa";
import { qaApi } from "../services/qaApi";
import { FREQUENCY_LABEL, FREQUENCY_OPTIONS, Modal, T, VISIT_TYPE, btn, chip, formatDate, hint, input, label, todayKe } from "../shared";

// Hands a visit's review to someone else (an admin or a supervisor of the workspace) — from the
// to-do page, when the reviewer can't get to it. Everything else about the visit stays.
export function HandOverDialog({ visit, onClose }) {
  const { data: reviewers = [] } = useQaReviewers();
  const [reviewerId, setReviewerId] = useState("");
  const save = useQaMutation(
    (id) => qaApi.updateVisit(visit.id, { scheduledDate: visit.scheduledDate, visitType: visit.visitType, templateId: visit.templateId, hubId: visit.hubId || null, reviewerId: id }),
    (r) => `${r.reviewerName || "The new reviewer"} now does the review of ${visit.teacherName}`,
  );
  const options = reviewers.filter((r) => r.id !== visit.reviewerId);
  return (
    <Modal
      title={`Hand over the review of ${visit.teacherName}`}
      onClose={onClose}
      footer={<>
        <button type="button" className="ci-btn" onClick={onClose} style={btn("secondary")}>Cancel</button>
        <button type="button" className="ci-btn" disabled={!reviewerId || save.isPending} onClick={() => save.mutate(reviewerId, { onSuccess: onClose })} style={btn("primary", { disabled: !reviewerId || save.isPending })}>
          {save.isPending ? "Saving…" : "Hand it over"}
        </button>
      </>}
    >
      <p style={{ ...hint, fontSize: 13, marginTop: 0 }}>
        The visit on <strong style={{ color: T.ink }}>{formatDate(visit.scheduledDate)}</strong> is with <strong style={{ color: T.ink }}>{visit.reviewerName || "nobody"}</strong>. The person you choose fills in the review; it shows on their to-do list straight away.
      </p>
      <label htmlFor="qa-handover" style={label}>Who does it now</label>
      <select id="qa-handover" value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} style={input}>
        <option value="">Choose someone…</option>
        {options.map((r) => <option key={r.id} value={r.id}>{r.name} — {r.kind === "supervisor" ? "Supervisor" : "Admin"}</option>)}
      </select>
    </Modal>
  );
}

// Plans visits — or regular visits — for several educators at once (the Educators table and the
// to-do page). One template, one day (or how often and from when), announced or a surprise; each
// educator's own supervisor does it unless someone is chosen. The answer says, per educator, what
// was planned and why any couldn't be.
export function BulkPlanDialog({ educators, mode = "visit", onClose }) {
  const qc = useQueryClient();
  const { data: templates = [] } = useQaTemplates({ status: "active" });
  const { data: reviewers = [] } = useQaReviewers();
  const [form, setForm] = useState({ templateId: "", reviewerId: "", visitType: "announced", scheduledDate: todayKe(), frequency: "quarterly", startDate: todayKe() });
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const schedule = mode === "schedule";
  const noSupervisor = educators.filter((e) => !e.supervisorId);

  const submit = async () => {
    setSaving(true);
    try {
      const body = { teacherIds: educators.map((e) => e.id), templateId: form.templateId, reviewerId: form.reviewerId || null, visitType: form.visitType,
        ...(schedule ? { frequency: form.frequency, startDate: form.startDate } : { scheduledDate: form.scheduledDate }) };
      const answer = schedule ? await qaApi.bulkSchedules(body) : await qaApi.bulkVisits(body);
      setResult(answer);
      qc.invalidateQueries({ queryKey: ["qa"] });
      if (answer.done) toast.success(`${answer.done} ${schedule ? (answer.done === 1 ? "educator now has regular visits" : "educators now have regular visits") : (answer.done === 1 ? "visit planned" : "visits planned")}`);
    } catch (err) {
      toast.error(qaErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    return (
      <Modal title={schedule ? "Regular visits" : "Visits planned"} onClose={onClose} footer={<button type="button" className="ci-btn" onClick={onClose} style={btn("primary")}>Done</button>}>
        <p style={{ ...hint, fontSize: 13, marginTop: 0 }}>{result.done} done{result.failed ? `, ${result.failed} not` : ""}.</p>
        <div style={{ display: "grid", gap: 6 }}>
          {result.results.map((r) => (
            <div key={r.teacherId} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: T.ink }}>
              {r.ok ? <FiCheck size={15} color="#2e7db5" style={{ marginTop: 2 }} /> : <FiAlertCircle size={15} color="#B45309" style={{ marginTop: 2 }} />}
              <span><strong>{r.name}</strong>{r.ok ? "" : <span style={{ color: T.inkMuted }}> — {r.error}</span>}</span>
            </div>
          ))}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={schedule ? `Regular visits for ${educators.length} educator${educators.length === 1 ? "" : "s"}` : `Plan visits for ${educators.length} educator${educators.length === 1 ? "" : "s"}`}
      onClose={onClose}
      width={620}
      footer={<>
        <button type="button" className="ci-btn" onClick={onClose} style={btn("secondary")}>Cancel</button>
        <button type="button" className="ci-btn" disabled={!form.templateId || saving} onClick={submit} style={btn("primary", { disabled: !form.templateId || saving })}>
          {saving ? "Planning…" : schedule ? "Set regular visits" : `Plan ${educators.length} visit${educators.length === 1 ? "" : "s"}`}
        </button>
      </>}
    >
      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "100%" }}>
        <p style={{ ...hint, fontSize: 13, margin: 0 }}>
          {educators.slice(0, 6).map((e) => e.name).join(", ")}{educators.length > 6 ? ` and ${educators.length - 6} more` : ""}. Each is planned on their own{schedule ? "; anyone who already has regular visits is left as they are" : ""}.
        </p>
        <div>
          <label htmlFor="qa-bulk-template" style={label}>Template</label>
          <select id="qa-bulk-template" value={form.templateId} onChange={(e) => set("templateId")(e.target.value)} style={input}>
            <option value="">Choose a template…</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        {reviewers.length > 0 && (
          <div>
            <label htmlFor="qa-bulk-reviewer" style={label}>Who does the QA</label>
            <select id="qa-bulk-reviewer" value={form.reviewerId} onChange={(e) => set("reviewerId")(e.target.value)} style={input}>
              <option value="">Each educator&apos;s own supervisor</option>
              {reviewers.map((r) => <option key={r.id} value={r.id}>{r.name} — {r.kind === "supervisor" ? "Supervisor" : "Admin"}</option>)}
            </select>
            {!form.reviewerId && noSupervisor.length > 0 && (
              <p style={{ ...hint, color: "#7A4F00" }}>{noSupervisor.length === 1 ? `${noSupervisor[0].name} has` : `${noSupervisor.length} of them have`} no supervisor — choose someone, or they&apos;ll be skipped.</p>
            )}
          </div>
        )}
        <div>
          <span style={label}>Visit</span>
          <div role="radiogroup" aria-label="Visit type" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {Object.entries(VISIT_TYPE).map(([key, look]) => (
              <button key={key} type="button" role="radio" aria-checked={form.visitType === key} onClick={() => set("visitType")(key)} style={chip(form.visitType === key)}>
                <look.icon size={13} style={{ marginRight: 6 }} />{look.label}
              </button>
            ))}
          </div>
          <p style={hint}>{VISIT_TYPE[form.visitType].help}</p>
        </div>
        {schedule ? (
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 200px" }}>
              <label htmlFor="qa-bulk-freq" style={label}>How often</label>
              <select id="qa-bulk-freq" value={form.frequency} onChange={(e) => set("frequency")(e.target.value)} style={input}>
                {FREQUENCY_OPTIONS.map((k) => <option key={k} value={k}>{FREQUENCY_LABEL[k]}</option>)}
              </select>
            </div>
            <div style={{ flex: "1 1 200px" }}>
              <label htmlFor="qa-bulk-start" style={label}>First visits</label>
              <input id="qa-bulk-start" type="date" value={form.startDate} onChange={(e) => set("startDate")(e.target.value)} style={input} />
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="qa-bulk-date" style={label}>Day of the visits</label>
            <input id="qa-bulk-date" type="date" value={form.scheduledDate} onChange={(e) => set("scheduledDate")(e.target.value)} style={{ ...input, width: "auto" }} />
            <p style={hint}>The same target day for each — move any of them afterwards from the visit&apos;s page.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
