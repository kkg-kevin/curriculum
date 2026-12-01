import { useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiClock, FiEdit2, FiPause, FiPlay, FiPlus, FiRefreshCw, FiTrash2, FiUsers, FiZap } from "react-icons/fi";
import { useCheckinRules, useMentorMutation } from "../hooks/useMentorCheckins";
import { mentorCheckinsApi } from "../services/mentorCheckinsApi";
import RuleDialog from "./RuleDialog";
import { FORMAT_LABEL, T, WEEKDAYS, formatDate } from "../shared";
import { StatePill, wbCard } from "../../../components/ui/Workbench";
import { askConfirm } from "../../../components/ui/AskDialog";

// What a rule did for a class or a learner, in the shared state words.
const TARGET_LOOK = {
  set_up: { state: "done", label: "Set up" },
  waiting: { state: "upcoming", label: "Waiting" },
  skipped: { state: "cancelled", label: "Skipped" },
  problem: { state: "overdue", label: "Needs you" },
  moved: { state: "overdue", label: "Session moved" },
};
const dayList = (days) => WEEKDAYS.filter((d) => days.includes(d.key)).map((d) => d.short).join(", ");

function TargetRow({ rule, t, base, canManage }) {
  const pause = useMentorMutation(() => mentorCheckinsApi.pauseRuleClass(rule.id, t.classId, !t.paused), t.paused ? "Back on for this class" : "Paused for this class");
  const look = TARGET_LOOK[t.state] || TARGET_LOOK.waiting;
  return (
    <div className="wb-row" style={{ padding: "10px 16px" }}>
      <div className="wb-row-main">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 13.5, color: T.ink }}>{t.learnerName ? `${t.learnerName} · ${t.className}` : t.className}</strong>
          {t.paused ? <StatePill state="cancelled" label="Paused" /> : <StatePill state={look.state} label={look.label} />}
          {t.hubName && <span style={{ fontSize: 12, color: T.inkMuted }}>{t.hubName}</span>}
        </div>
        <div style={{ marginTop: 3, fontSize: 12.5, color: T.inkMuted, display: "flex", gap: 12, flexWrap: "wrap" }}>
          {t.triggerDate && <span>{t.learnerName ? "Reached it" : "Reaches it"} {formatDate(t.triggerDate, { weekday: "short", day: "numeric", month: "short" })}</span>}
          {t.note && <span style={{ color: ["problem", "moved"].includes(t.state) ? "#7A4F00" : T.inkMuted, fontWeight: ["problem", "moved"].includes(t.state) ? 700 : 400 }}>{t.note}</span>}
        </div>
      </div>
      <div className="wb-row-actions">
        {t.meetingId && <Link to={`${base}/meetings/${t.meetingId}`} className="wb-btn wb-btn-quiet">Check-in <FiArrowRight size={13} /></Link>}
        {!t.meetingId && t.roundId && <Link to={`${base}/rounds/${t.roundId}`} className="wb-btn wb-btn-quiet">Check-ins <FiArrowRight size={13} /></Link>}
        {canManage && !t.learnerName && (
          <button type="button" className="wb-btn wb-btn-quiet" disabled={pause.isPending} onClick={() => pause.mutate()}>{t.paused ? <><FiPlay size={13} /> Turn back on</> : <><FiPause size={13} /> Pause for this class</>}</button>
        )}
      </div>
    </div>
  );
}

function RuleCard({ rule, base, canManage, onEdit }) {
  const [open, setOpen] = useState(rule.counts.problem > 0);
  const status = useMentorMutation(() => mentorCheckinsApi.setRuleStatus(rule.id, rule.status === "active" ? "paused" : "active"), rule.status === "active" ? "Rule paused" : "Rule back on");
  const remove = useMentorMutation(() => mentorCheckinsApi.deleteRule(rule.id), "Rule deleted — check-ins it set up stay");
  const byLearner = rule.trigger === "learner";
  const rows = byLearner ? rule.learners : rule.classes;
  const ordered = [...rows].sort((a, b) => ["problem", "moved", "waiting", "set_up", "skipped"].indexOf(a.state) - ["problem", "moved", "waiting", "set_up", "skipped"].indexOf(b.state));
  const pausedClasses = byLearner ? rule.classes.filter((c) => c.paused) : [];
  return (
    <section style={{ ...wbCard, overflow: "hidden", opacity: rule.status === "paused" ? 0.8 : 1 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "14px 16px", flexWrap: "wrap" }}>
        <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 10, display: "grid", placeItems: "center", background: "#EAF6FD", color: "#25476a", flexShrink: 0 }}>{byLearner ? <FiUsers size={16} /> : <FiClock size={16} />}</span>
        <div style={{ flex: "1 1 320px", minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong style={{ fontSize: 15, color: T.ink }}>{rule.courseName}</strong>
            <StatePill state={rule.status === "active" ? "done" : "cancelled"} label={rule.status === "active" ? "On" : "Paused"} />
          </div>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "#374151", lineHeight: 1.5 }}>
            {byLearner ? "When each learner reaches" : "When a class reaches"} <strong>{rule.triggerLabel}</strong>
            {byLearner ? ", their family gets a check-in" : " on its timetable, its families get check-ins"} {rule.offsetDays ? `from ${rule.offsetDays} day${rule.offsetDays === 1 ? "" : "s"} after` : "from the day"}, within {rule.windowDays} days.
          </p>
          <p style={{ margin: "3px 0 0", fontSize: 12.5, color: T.inkMuted }}>
            {dayList(rule.days)} · {rule.dayStart}–{rule.dayEnd} · {rule.minutes} min · {rule.format === "online" ? FORMAT_LABEL.online : rule.location || FORMAT_LABEL.in_person}{rule.templateName ? ` · ${rule.templateName}` : ""}{rule.skipRecentDays ? ` · skips families met in the last ${rule.skipRecentDays} days` : ""}
          </p>
          {rule.problem && <p style={{ margin: "6px 0 0", fontSize: 12.5, fontWeight: 700, color: "#7A4F00" }}>{rule.problem}</p>}
        </div>
        {canManage && (
          <div className="wb-row-actions">
            <button type="button" className="wb-btn" onClick={() => onEdit(rule)}><FiEdit2 size={13} /> Edit</button>
            <button type="button" className="wb-btn" disabled={status.isPending} onClick={() => status.mutate()}>{rule.status === "active" ? <><FiPause size={13} /> Pause</> : <><FiPlay size={13} /> Turn on</>}</button>
            <button type="button" className="wb-btn wb-btn-quiet wb-btn-danger" disabled={remove.isPending} onClick={async () => { if (await askConfirm({ title: `Delete the automatic check-ins for ${rule.courseName}?`, message: "No more will be set up. Check-ins it already set up stay as they are.", confirmLabel: "Delete rule", tone: "danger" })) remove.mutate(); }}><FiTrash2 size={13} /></button>
          </div>
        )}
      </div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        style={{ all: "unset", cursor: "pointer", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "10px 16px", borderTop: "1px solid #EEF1F5", background: "#F8FAFC", width: "100%", boxSizing: "border-box", fontSize: 12.5, color: "#374151" }}>
        <strong>{byLearner ? `${rows.length} learner${rows.length === 1 ? "" : "s"}` : `${rows.length} class${rows.length === 1 ? "" : "es"}`}</strong>
        {Object.entries(TARGET_LOOK).filter(([k]) => k !== "moved" && rule.counts[k]).map(([k, look]) => <StatePill key={k} state={look.state} label={`${rule.counts[k]} ${look.label.toLowerCase()}`} />)}
        <span style={{ marginLeft: "auto", color: "#2e7db5", fontWeight: 700 }}>{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div>
          {ordered.length === 0 && <p style={{ margin: 0, padding: "12px 16px", fontSize: 13, color: T.inkMuted }}>{byLearner ? "No learner has reached it since the rule began." : "No class has this course on its timetable yet."}</p>}
          {ordered.map((t) => <TargetRow key={t.id} rule={rule} t={t} base={base} canManage={canManage} />)}
          {byLearner && rule.classes.length > 0 && (
            <div style={{ padding: "10px 16px", borderTop: "1px solid #EEF1F5", display: "grid", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: T.inkMuted }}>Classes {pausedClasses.length ? `(${pausedClasses.length} paused)` : ""}</span>
              {rule.classes.map((c) => <TargetRow key={c.id} rule={rule} t={{ ...c, note: c.paused ? "Paused — learners here get no automatic check-ins" : c.note }} base={base} canManage={canManage} />)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// Automatic check-ins (1 Dec 2026): rules that set check-ins up as classes or learners reach a
// session of a course. They run every hour (and when this page opens); Run now runs them at once.
export default function AutomaticTab({ base, canManage }) {
  const { data: rules = [], isLoading, isError, error } = useCheckinRules();
  const [dialog, setDialog] = useState(null); // { rule? }
  const run = useMentorMutation(() => mentorCheckinsApi.runRules(), (r) => (r.rounds || r.meetings ? `Set up ${r.rounds ? `${r.rounds} round${r.rounds === 1 ? "" : "s"}` : ""}${r.rounds && r.meetings ? " and " : ""}${r.meetings ? `${r.meetings} family check-in${r.meetings === 1 ? "" : "s"}` : ""}` : "Checked — nothing new to set up"));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <p style={{ margin: 0, fontSize: 13, color: T.inkMuted, flex: "1 1 320px", lineHeight: 1.5 }}>
          Check-ins set up by themselves as a class (or each learner) reaches a session of a course — drawn, checked against the educators&apos; timetables and sent to families just like ones you set up. They run every hour.
        </p>
        {canManage && rules.length > 0 && <button type="button" className="wb-btn" disabled={run.isPending} onClick={() => run.mutate()}><FiRefreshCw size={13} /> {run.isPending ? "Running…" : "Run now"}</button>}
        {canManage && <button type="button" className="wb-btn wb-btn-primary" onClick={() => setDialog({})}><FiPlus size={13} /> New rule</button>}
      </div>
      {isLoading && <p style={{ fontSize: 13, color: T.inkMuted }}>Loading…</p>}
      {isError && <p style={{ fontSize: 13, color: "#B91C1C" }}>{error?.message || "The rules couldn't be loaded."}</p>}
      {!isLoading && !isError && rules.length === 0 && (
        <section style={{ ...wbCard, padding: "28px 20px", textAlign: "center", display: "grid", gap: 8, justifyItems: "center" }}>
          <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, display: "grid", placeItems: "center", background: "#FFF5E1", color: "#7A4F00" }}><FiZap size={20} /></span>
          <strong style={{ fontSize: 15, color: T.ink }}>No automatic check-ins yet</strong>
          <p style={{ margin: 0, fontSize: 13, color: T.inkMuted, maxWidth: 520 }}>For example: &ldquo;When a class reaches Session 6 of Code Foundations, set up parent check-ins for its families over the next 10 days.&rdquo;</p>
          {canManage && <button type="button" className="wb-btn wb-btn-primary" onClick={() => setDialog({})}><FiPlus size={13} /> Make the first rule</button>}
        </section>
      )}
      {rules.map((r) => <RuleCard key={r.id} rule={r} base={base} canManage={canManage} onEdit={(rule) => setDialog({ rule })} />)}
      {dialog && <RuleDialog rule={dialog.rule} onClose={() => setDialog(null)} />}
    </div>
  );
}
