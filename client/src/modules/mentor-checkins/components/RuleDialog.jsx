import { useMemo, useState } from "react";
import { FiClock, FiUsers } from "react-icons/fi";
import { useMentorMutation, useRuleOptions } from "../hooks/useMentorCheckins";
import { mentorCheckinsApi } from "../services/mentorCheckinsApi";
import { templateSource, useSourceTemplates } from "../../qa/templateSources";
import { FORMAT_LABEL, Modal, T, WEEKDAYS, btn, chip, hint, input, label } from "../shared";

const EMPTY = {
  courseId: "", trigger: "class", point: "session", sessionId: "", offsetDays: 2, windowDays: 10,
  days: ["monday", "tuesday", "wednesday", "thursday", "friday"], dayStart: "15:00", dayEnd: "17:00", minutes: 20, gapMinutes: 5, spread: "spread",
  format: "in_person", meetingLink: "", location: "", templateId: "", skipRecentDays: 21,
};
const errorFrom = (err) => (err?.errors?.length ? err.errors.map((e) => e.message) : [err?.message || "Something went wrong"]);

const TRIGGERS = [
  { key: "class", icon: FiClock, title: "When the class reaches it on its timetable", help: "One round for the whole class's families, set up two weeks ahead so the check-ins land right after the session. For classes with a timetable." },
  { key: "learner", icon: FiUsers, title: "When each learner reaches it", help: "Their session report for it is published, and their family gets the next free check-in. For learners who move at their own pace." },
];

// Making or changing an automatic check-in rule (1 Dec 2026): the course and the moment (a session,
// halfway, the last), the trigger, then the same settings a round set up by hand has.
export default function RuleDialog({ rule = null, onClose }) {
  const { data: options, isLoading } = useRuleOptions();
  const { data: templates = [] } = useSourceTemplates(templateSource("mentor"), { status: "active" });
  const [form, setForm] = useState(() => (rule ? {
    ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, rule[k] ?? EMPTY[k]])),
    sessionId: rule.sessionId || "", meetingLink: rule.meetingLink || "", location: rule.location || "", templateId: rule.templateId || "",
  } : EMPTY));
  const [problems, setProblems] = useState([]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleDay = (d) => set("days")(form.days.includes(d) ? form.days.filter((x) => x !== d) : [...form.days, d]);
  const courses = options?.courses || [];
  const course = courses.find((c) => c.id === form.courseId) || null;
  const save = useMentorMutation(
    (body) => (rule ? mentorCheckinsApi.updateRule(rule.id, body) : mentorCheckinsApi.createRule(body)),
    rule ? "Rule saved — it applies to check-ins set up from now on" : "Rule made — it runs now, and every hour",
    { toastErrors: false },
  );
  const moment = useMemo(() => {
    if (!course) return null;
    if (form.point === "halfway") return course.sessions[Math.ceil(course.sessions.length / 2) - 1];
    if (form.point === "last") return course.sessions[course.sessions.length - 1];
    return course.sessions.find((s) => s.id === form.sessionId) || null;
  }, [course, form.point, form.sessionId]);

  const submit = () => {
    setProblems([]);
    save.mutate({
      ...form, sessionId: form.point === "session" ? form.sessionId || null : null,
      offsetDays: Number(form.offsetDays), windowDays: Number(form.windowDays), minutes: Number(form.minutes), gapMinutes: Number(form.gapMinutes), skipRecentDays: Number(form.skipRecentDays),
      meetingLink: form.format === "online" ? form.meetingLink.trim() || null : null, location: form.format === "in_person" ? form.location.trim() || null : null,
      templateId: form.templateId || null,
    }, { onSuccess: onClose, onError: (err) => setProblems(errorFrom(err)) });
  };

  return (
    <Modal
      title={rule ? "Change the automatic check-ins" : "New automatic check-ins"}
      onClose={onClose}
      width={720}
      footer={<>
        <button type="button" className="ci-btn" onClick={onClose} style={btn("secondary")}>Cancel</button>
        <button type="button" className="ci-btn" onClick={submit} disabled={save.isPending || !form.courseId} style={btn("primary", { disabled: save.isPending || !form.courseId })}>{save.isPending ? "Saving…" : rule ? "Save rule" : "Make the rule"}</button>
      </>}
    >
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "100%" }}>
        <section style={{ display: "grid", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: T.ink }}>1 · When</p>
          <div>
            <label htmlFor="ar-course" style={label}>Course</label>
            <select id="ar-course" value={form.courseId} disabled={Boolean(rule)} onChange={(e) => setForm((f) => ({ ...f, courseId: e.target.value, sessionId: "" }))} style={input}>
              <option value="">{isLoading ? "Loading…" : "Choose the course…"}</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.sessions.length} session{c.sessions.length === 1 ? "" : "s"}{c.onTimetable ? "" : " (no class timetable yet)"}</option>)}
            </select>
            {rule && <p style={hint}>A rule stays with its course and trigger — make a new rule for another.</p>}
          </div>
          {course && (
            <div>
              <span style={label}>After</span>
              <div role="radiogroup" aria-label="After" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                {[["session", "A session I choose"], ["halfway", "Halfway"], ["last", "The last session"]].map(([k, text]) => (
                  <button key={k} type="button" role="radio" aria-checked={form.point === k} onClick={() => set("point")(k)} style={chip(form.point === k)}>{text}</button>
                ))}
              </div>
              {form.point === "session" ? (
                <select aria-label="Session" value={form.sessionId} onChange={(e) => set("sessionId")(e.target.value)} style={input}>
                  <option value="">Choose the session…</option>
                  {course.sessions.map((s) => <option key={s.id} value={s.id}>{s.position}. {s.label}</option>)}
                </select>
              ) : moment && <p style={{ ...hint, margin: 0 }}>That&apos;s {moment.label} ({moment.position} of {course.sessions.length}).</p>}
            </div>
          )}
          <div style={{ display: "grid", gap: 8 }}>
            {TRIGGERS.map((t) => {
              const on = form.trigger === t.key;
              const Icon = t.icon;
              return (
                <button key={t.key} type="button" role="radio" aria-checked={on} disabled={Boolean(rule)} onClick={() => set("trigger")(t.key)}
                  style={{ display: "flex", gap: 10, alignItems: "flex-start", textAlign: "left", padding: "10px 12px", borderRadius: 12, border: `1.5px solid ${on ? "#25476a" : T.border}`, background: on ? "#F1F6FB" : "#fff", cursor: rule ? "default" : "pointer", fontFamily: "inherit", opacity: rule && !on ? 0.5 : 1 }}>
                  <Icon size={16} color={on ? "#25476a" : T.inkMuted} style={{ marginTop: 2, flexShrink: 0 }} />
                  <span><strong style={{ fontSize: 13.5, color: T.ink }}>{t.title}</strong><span style={{ display: "block", fontSize: 12.5, color: T.inkMuted, marginTop: 2 }}>{t.help}</span></span>
                </button>
              );
            })}
            {course && form.trigger === "class" && !course.onTimetable && <p style={{ ...hint, color: "#7A4F00", margin: 0 }}>No class has {course.name} on its timetable yet — the rule waits until one does.</p>}
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 180px" }}>
              <label htmlFor="ar-offset" style={label}>Start the check-ins</label>
              <select id="ar-offset" value={form.offsetDays} onChange={(e) => set("offsetDays")(Number(e.target.value))} style={input}>
                {[0, 1, 2, 3, 5, 7, 14].map((n) => <option key={n} value={n}>{n === 0 ? "On the day of the session" : `${n} day${n === 1 ? "" : "s"} after it`}</option>)}
              </select>
            </div>
            <div style={{ flex: "1 1 180px" }}>
              <label htmlFor="ar-window" style={label}>Over</label>
              <select id="ar-window" value={form.windowDays} onChange={(e) => set("windowDays")(Number(e.target.value))} style={input}>
                {[5, 7, 10, 14, 21, 30].map((n) => <option key={n} value={n}>{n} days</option>)}
              </select>
            </div>
          </div>
          <p style={{ ...hint, margin: 0 }}>Families always get at least 3 days&apos; notice, so check-ins never start sooner than that.</p>
        </section>

        <section style={{ display: "grid", gap: 10, paddingTop: 14, borderTop: "1px solid #EEF1F5" }}>
          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: T.ink }}>2 · The check-ins</p>
          <div>
            <span style={label}>Days of the week</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {WEEKDAYS.map((d) => <button key={d.key} type="button" aria-pressed={form.days.includes(d.key)} onClick={() => toggleDay(d.key)} style={chip(form.days.includes(d.key))}>{d.short}</button>)}
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 120px" }}><label htmlFor="ar-from" style={label}>From</label><input id="ar-from" type="time" value={form.dayStart} onChange={(e) => set("dayStart")(e.target.value)} style={input} /></div>
            <div style={{ flex: "1 1 120px" }}><label htmlFor="ar-until" style={label}>Until</label><input id="ar-until" type="time" value={form.dayEnd} onChange={(e) => set("dayEnd")(e.target.value)} style={input} /></div>
            <div style={{ flex: "1 1 120px" }}>
              <label htmlFor="ar-len" style={label}>Each check-in</label>
              <select id="ar-len" value={form.minutes} onChange={(e) => set("minutes")(Number(e.target.value))} style={input}>{[10, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select>
            </div>
            <div style={{ flex: "1 1 120px" }}>
              <label htmlFor="ar-gap" style={label}>Gap between</label>
              <select id="ar-gap" value={form.gapMinutes} onChange={(e) => set("gapMinutes")(Number(e.target.value))} style={input}>{[0, 5, 10, 15].map((n) => <option key={n} value={n}>{n ? `${n} minutes` : "None"}</option>)}</select>
            </div>
          </div>
          {form.trigger === "class" && (
            <div>
              <span style={label}>How the times are spread</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" role="radio" aria-checked={form.spread === "spread"} onClick={() => set("spread")("spread")} style={chip(form.spread === "spread")}>Across the days</button>
                <button type="button" role="radio" aria-checked={form.spread === "earliest"} onClick={() => set("spread")("earliest")} style={chip(form.spread === "earliest")}>Earliest times first</button>
              </div>
            </div>
          )}
          <div>
            <span style={label}>Held</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {Object.entries(FORMAT_LABEL).map(([k, text]) => <button key={k} type="button" role="radio" aria-checked={form.format === k} onClick={() => set("format")(k)} style={chip(form.format === k)}>{text}</button>)}
            </div>
          </div>
          {form.format === "online"
            ? <div><label htmlFor="ar-link" style={label}>Link to join</label><input id="ar-link" type="url" value={form.meetingLink} onChange={(e) => set("meetingLink")(e.target.value)} placeholder="https://meet.google.com/abc-defg-hij" style={input} maxLength={500} /></div>
            : <div><label htmlFor="ar-place" style={label}>Where <span style={{ fontWeight: 500, color: T.inkFaint }}>(optional)</span></label><input id="ar-place" value={form.location} onChange={(e) => set("location")(e.target.value)} placeholder="e.g. The hub's front office" style={input} maxLength={255} /></div>}
          <div>
            <label htmlFor="ar-template" style={label}>Report template <span style={{ fontWeight: 500, color: T.inkFaint }}>(optional)</span></label>
            <select id="ar-template" value={form.templateId} onChange={(e) => set("templateId")(e.target.value)} style={input}>
              <option value="">No template — the two written parts only</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ar-skip" style={label}>Skip a family (or class) that had a check-in in the last</label>
            <select id="ar-skip" value={form.skipRecentDays} onChange={(e) => set("skipRecentDays")(Number(e.target.value))} style={{ ...input, width: "auto" }}>
              {[0, 7, 14, 21, 30, 60].map((n) => <option key={n} value={n}>{n ? `${n} days` : "Never skip"}</option>)}
            </select>
            <p style={hint}>So families aren&apos;t asked twice when you&apos;ve just set check-ins up by hand.</p>
          </div>
        </section>
        {problems.length > 0 && <div style={{ color: "#B91C1C", fontSize: 12.5 }}>{problems.map((p) => <p key={p} style={{ margin: 0 }}>{p}</p>)}</div>}
      </div>
    </Modal>
  );
}
