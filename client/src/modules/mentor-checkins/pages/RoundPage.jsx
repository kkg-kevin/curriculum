import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FiArrowLeft, FiCalendar, FiCheckCircle, FiClock, FiEdit2, FiMapPin, FiSlash, FiUserPlus, FiVideo, FiXCircle } from "react-icons/fi";
import { useMentorMutation, useRound } from "../hooks/useMentorCheckins";
import { mentorCheckinsApi } from "../services/mentorCheckinsApi";
import MeetingActions from "../components/MeetingActions";
import { CheckinStyles, FORMAT_LABEL, Modal, Pill, T, btn, card, childNames, font, formatDate, hint, input, label, safeMeetingLink, shortDay, stateFor, useMentorBase, workLabelOf, workStateOf } from "../shared";
import { StackedBar, StatePill, WorkbenchStyles, plural, remindedText } from "../../../components/ui/Workbench";
import RecordStamp from "../../activity/components/RecordStamp";

import { askConfirm } from "../../../components/ui/AskDialog";
// The schedule's filter chips — the shared work states.
const CHIPS = [
  { key: "", label: "All" },
  { key: "overdue", label: "Report overdue" },
  { key: "upcoming", label: "Upcoming" },
  { key: "today", label: "Today" },
  { key: "with_parent", label: "With the parent" },
  { key: "done", label: "Done" },
  { key: "missed", label: "Missed" },
  { key: "cancelled", label: "Cancelled" },
];

const WEEKDAY_SHORT = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };

// Changing the link (online) or the place (in person) after publishing.
function WhereDialog({ round, onClose }) {
  const online = round.format === "online";
  const [value, setValue] = useState(online ? round.meetingLink || "" : round.location || "");
  const [problem, setProblem] = useState("");
  const save = useMentorMutation((body) => mentorCheckinsApi.updateRound(round.id, body), "Saved", { toastErrors: false });
  return (
    <Modal
      title={online ? "Link to join" : "Where"}
      onClose={onClose}
      footer={<>
        <button type="button" className="ci-btn" onClick={onClose} style={btn("secondary")}>Cancel</button>
        <button type="button" className="ci-btn" disabled={save.isPending} onClick={() => save.mutate(online ? { meetingLink: value.trim() || null } : { location: value.trim() || null }, { onSuccess: onClose, onError: (e) => setProblem(e?.message || "Couldn't save") })} style={btn("primary", { disabled: save.isPending })}>Save</button>
      </>}
    >
      <label htmlFor="mc-where" style={label}>{online ? "The meeting link" : "The place"}</label>
      <input id="mc-where" value={value} onChange={(e) => setValue(e.target.value)} style={input} maxLength={online ? 500 : 255} placeholder={online ? "https://meet.google.com/abc-defg-hij" : "e.g. The hub's front office"} />
      <p style={hint}>Reminders from now on, and every check-in page, show the new {online ? "link" : "place"}.</p>
      {problem && <p style={{ margin: "8px 0 0", color: "#B91C1C", fontSize: 12.5 }}>{problem}</p>}
    </Modal>
  );
}

// One class's round of parent check-ins: the schedule, family by family, and where each stands.
// Managers move a family's time, cancel one check-in or the whole round, and change the link or
// place. Educators, the hub and supervisors read it.
export default function RoundPage() {
  const { id } = useParams();
  const base = useMentorBase();
  const { data: round, isLoading, isError, error } = useRound(id);
  const [whereOpen, setWhereOpen] = useState(false);
  const [only, setOnly] = useState("");
  const cancelRound = useMentorMutation(() => mentorCheckinsApi.cancelRound(id), "Check-ins cancelled — the families and educators have been told");

  if (isLoading) return <p style={{ ...hint, fontFamily: font }}>Loading…</p>;
  if (isError || !round) {
    return (
      <div style={{ fontFamily: font }}>
        <Link to={base} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: T.accentMid, textDecoration: "none" }}><FiArrowLeft size={14} /> Back</Link>
        <p style={{ marginTop: 14, color: "#B91C1C", fontSize: 14 }}>{error?.message || "These check-ins couldn't be found."}</p>
      </div>
    );
  }
  const { permissions: can } = round;
  const c = round.counts;
  const viewer = base === "/mentor-checkins" ? "manager" : "staff";
  const link = safeMeetingLink(round.meetingLink);

  return (
    <div style={{ fontFamily: font, display: "flex", flexDirection: "column", gap: 16, width: "100%", minWidth: 0 }}>
      <CheckinStyles />
      <WorkbenchStyles />
      <Link to={base === "/mentor-checkins" ? `${base}?tab=rounds` : `${base}?tab=classes`} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: T.accentMid, textDecoration: "none", alignSelf: "flex-start" }}><FiArrowLeft size={14} /> Parent–Mentor Check-ins</Link>

      <section style={{ ...card, padding: "18px 20px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900, color: T.ink }}>{round.className}</h1>
              <span style={{ fontSize: 14, color: T.inkMuted }}>{round.hubName}</span>
              {round.status === "cancelled" && <Pill look={{ bg: "#FEF2F2", color: "#B91C1C" }}>Cancelled</Pill>}
              {round.auto && <Pill look={{ bg: "#FFF5E1", color: "#7A4F00" }}>Set up automatically</Pill>}
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 8, fontSize: 13, color: T.inkMuted }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiCalendar size={13} /> {formatDate(round.windowStart, { day: "numeric", month: "short" })} – {formatDate(round.windowEnd, { day: "numeric", month: "short", year: "numeric" })}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiClock size={13} /> {round.days.map((d) => WEEKDAY_SHORT[d]).join(", ")} · {round.dayStart}–{round.dayEnd} · {round.minutes} min each</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>{round.format === "online" ? <FiVideo size={13} /> : <FiMapPin size={13} />}{round.format === "online" ? (link ? <a href={link} target="_blank" rel="noopener noreferrer" style={{ color: T.accentMid }}>{FORMAT_LABEL.online}</a> : FORMAT_LABEL.online) : round.location || FORMAT_LABEL.in_person}</span>
            </div>
            <p style={{ margin: "8px 0 0", fontSize: 13, color: "#374151" }}><strong>Educators:</strong> {round.educatorNames.join(", ") || "—"}{round.templateName ? <> · <strong>Template:</strong> {round.templateName}</> : null}</p>
            {round.createdByName ? <p style={{ ...hint, marginTop: 4 }}>Set up by {round.createdByName}</p> : round.auto ? <p style={{ ...hint, marginTop: 4 }}>Set up by a rule (Automatic tab){viewer === "manager" ? <> · <Link to="/mentor-checkins?tab=auto" style={{ color: T.accentMid }}>see the rule</Link></> : null}</p> : null}
          </div>
          {can.canCancel && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="button" className="ci-btn" onClick={() => setWhereOpen(true)} style={btn("secondary", { size: "sm" })}><FiEdit2 size={13} /> {round.format === "online" ? "Change link" : "Change place"}</button>
              <button
                type="button" className="ci-btn" disabled={cancelRound.isPending}
                onClick={async () => { if (await askConfirm({ title: `Cancel the check-ins still to come for ${round.className}?`, message: "Every family and educator is told. Reports already written stay.", confirmLabel: "Cancel check-ins", cancelLabel: "Keep them", tone: "danger" })) cancelRound.mutate(); }}
                style={btn("danger", { size: "sm", disabled: cancelRound.isPending })}
              >
                <FiSlash size={13} /> Cancel all
              </button>
            </div>
          )}
        </div>
        {/* Where the round stands, at a glance (1 Dec 2026) — the same words and colours as everywhere. */}
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #F3F4F6" }}>
          <p style={{ margin: "0 0 8px", fontSize: 13, color: T.ink }}><strong>{plural(c.total, "family", "families")}</strong>{c.upcoming ? <span style={{ color: T.inkMuted }}> · {c.confirmed} of {c.upcoming} still to come confirmed</span> : null}</p>
          <StackedBar total={c.total} parts={[
            { state: "done", value: c.approved },
            { state: "with_parent", value: c.awaitingApproval },
            { state: "overdue", value: c.reportDue, label: "Report overdue" },
            { state: "upcoming", value: c.upcoming, label: "To come" },
            { state: "missed", value: c.missed },
            { state: "cancelled", value: c.cancelled },
          ]} />
        </div>
      </section>
      {/* Who created it, who changed it last (admin side only — modules/activity). */}
      <RecordStamp type="mentor_checkin_rounds" id={id} />

      <section style={{ ...card, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "14px 20px 8px" }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink, flex: 1 }}>Schedule</h2>
          {/* Narrow the schedule to one state. */}
          <div role="group" aria-label="Show" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {CHIPS.filter((chip) => !chip.key || round.meetings.some((m) => workStateOf(m) === chip.key)).map((chip) => (
              <button key={chip.key || "all"} type="button" aria-pressed={only === chip.key} onClick={() => setOnly(chip.key)} className="wb-btn" style={only === chip.key ? { background: "#25476a", borderColor: "#25476a", color: "#fff", height: 30 } : { height: 30 }}>
                {chip.label}{chip.key ? ` (${round.meetings.filter((m) => workStateOf(m) === chip.key).length})` : ""}
              </button>
            ))}
          </div>
        </div>
        {round.meetings.filter((m) => !only || workStateOf(m) === only).map((m) => {
          const live = ["upcoming", "today"].includes(m.state);
          const reminded = remindedText(m.state === "report_due" ? m.educatorsRemindedAt : m.parentRemindedAt);
          return (
            <div key={m.id} className="wb-row" style={{ padding: "11px 20px" }}>
              <div style={{ width: 120, flexShrink: 0 }}>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: T.ink }}>{shortDay(m.date)}</p>
                <p style={{ margin: 0, fontSize: 12.5, color: T.inkMuted }}>{m.startTime}–{m.endTime}</p>
              </div>
              <Link to={`${base}/meetings/${m.id}`} style={{ flex: "1 1 200px", minWidth: 0, textDecoration: "none" }}>
                <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: T.ink }}>{childNames(m)}</p>
                <p style={{ margin: 0, fontSize: 12, color: T.inkMuted }}>{m.parentName}{reminded ? ` · ${reminded}` : ""}</p>
              </Link>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                {viewer === "manager" ? <StatePill state={workStateOf(m)} label={workLabelOf(m)} /> : <Pill look={stateFor(m.state, viewer)} />}
                {live && (m.confirmed
                  ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, fontWeight: 700, color: "#25476a" }}><FiCheckCircle size={12} /> Confirmed{m.parentChangedAt ? " (their pick)" : ""}</span>
                  : <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, fontWeight: 700, color: "#7A4F00" }}><FiXCircle size={12} /> Not confirmed yet</span>)}
                {m.score != null && <Pill look={{ bg: "#E6ECF3", color: "#25476a" }}>{m.score}%</Pill>}
              </div>
              {can.canManage && round.status === "published" && (
                <div className="wb-row-actions" style={{ marginLeft: "auto" }}>
                  <MeetingActions m={m} canManage />
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Families of the class not in this round (1 Dec 2026, managers): learners whose parent can't
          sign in, and families with a login who joined the class after it was set up. */}
      {round.leftOut && (round.leftOut.withoutLogin.length > 0 || round.leftOut.notInRound.length > 0) && (
        <section style={{ ...card, padding: "16px 20px", display: "grid", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>Not in this round</h2>
          {round.leftOut.notInRound.length > 0 && (
            <div>
              <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 700, color: "#7A4F00" }}>Joined the class since ({round.leftOut.notInRound.length}) — they can sign in, but have no check-in here</p>
              <p style={{ margin: 0, fontSize: 13, color: T.inkSoft || "#374151", lineHeight: 1.6 }}>{round.leftOut.notInRound.map((f) => `${f.learners.map((l) => l.name).join(" & ")} (${f.parentName})`).join(" · ")}</p>
              {can.canManage && <Link to={`${base}/rounds/new?hubId=${round.hubId}&classId=${round.classId}`} className="wb-btn" style={{ marginTop: 8 }}><FiUserPlus size={13} /> Set up check-ins for them</Link>}
            </div>
          )}
          {round.leftOut.withoutLogin.length > 0 && (
            <div>
              <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 700, color: T.ink }}>No parent login ({round.leftOut.withoutLogin.length}) — they can&apos;t be booked until their parent can sign in</p>
              <div style={{ display: "grid", gap: 4 }}>
                {round.leftOut.withoutLogin.map((l) => (
                  <div key={l.id} style={{ fontSize: 13, color: "#374151" }}>
                    {viewer === "manager" ? <Link to={`/learners/${l.id}`} style={{ fontWeight: 700, color: "#25476a" }}>{l.name}</Link> : <strong>{l.name}</strong>}
                    <span style={{ color: T.inkMuted }}> · {l.reason}{l.guardianName ? ` (${l.guardianName})` : ""}</span>
                  </div>
                ))}
              </div>
              <p style={{ ...hint, marginTop: 6 }}>Open the learner and add their parent&apos;s email (Parent tab) so a parent login can be made.</p>
            </div>
          )}
        </section>
      )}
      {whereOpen && <WhereDialog round={round} onClose={() => setWhereOpen(false)} />}
    </div>
  );
}
