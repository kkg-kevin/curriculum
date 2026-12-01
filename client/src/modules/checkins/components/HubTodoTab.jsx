import { useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiCalendar, FiCheck, FiCheckSquare, FiEdit3, FiHome, FiMapPin, FiPlus, FiUsers, FiVideo } from "react-icons/fi";
import { useCheckinMutation } from "../hooks/useCheckins";
import { checkinsApi } from "../services/checkinsApi";
import ScheduleDialog from "./ScheduleDialog";
import { FORMAT_LABEL, formatDate, sessionWork, taskWork, useCheckinsBase } from "../shared";
import { RemindButton, RowMeta, RowTitle, StatePill, TodoRow, TodoSection, remindedText } from "../../../components/ui/Workbench";
import RichContent from "../../assessments/components/RichContent";

const SHOWN = 8;

function SessionMeta({ s }) {
  return (
    <RowMeta>
      <span><FiCalendar size={12} style={{ verticalAlign: -1 }} /> {formatDate(s.scheduledDate)}</span>
      <span>{s.format === "online" ? <FiVideo size={12} style={{ verticalAlign: -1 }} /> : <FiMapPin size={12} style={{ verticalAlign: -1 }} />} {FORMAT_LABEL[s.format]}</span>
      <span>{[s.accountManagerName, s.trainingLeadName].filter(Boolean).join(" & ") || "Nobody named"}</span>
      {s.leadsRemindedAt && <span>{remindedText(s.leadsRemindedAt)}</span>}
    </RowMeta>
  );
}

// A report someone else is to write: remind its Account Manager and Training Lead.
function OtherReportRow({ s, base }) {
  const remind = useCheckinMutation(() => checkinsApi.remindLeads(s.id), (r) => (r.alreadyToday ? "Already reminded today" : "The Account Manager and Training Lead have been reminded"));
  return (
    <TodoRow highlight={s.daysLate > 7} actions={<>
      <RemindButton remindedAt={s.leadsRemindedAt} pending={remind.isPending} onRemind={() => remind.mutate()} label="Remind them" />
      <Link to={`/settings/learning-hubs/${s.hubId}/edit`} className="wb-btn wb-btn-quiet" title="Change who runs this hub's check-ins">Change people</Link>
      <Link to={`${base}/sessions/${s.id}`} className="wb-btn wb-btn-quiet">Open <FiArrowRight size={13} /></Link>
    </>}>
      <RowTitle to={`${base}/sessions/${s.id}`} extra={<StatePill {...sessionWork(s)} />}>{s.hubName || "Hub"}</RowTitle>
      <SessionMeta s={s} />
    </TodoRow>
  );
}

// A task past (or at) its deadline: tick it done, or remind the person it's for.
function TaskTodoRow({ t, base }) {
  const tick = useCheckinMutation(() => checkinsApi.setTaskStatus(t.id, "done"), "Task done");
  const remind = useCheckinMutation(() => checkinsApi.remindTask(t.id), (r) => (r.alreadyToday ? "Already reminded today" : `${t.assigneeName || "They"} ${t.assigneeName ? "has" : "have"} been reminded`));
  return (
    <TodoRow highlight={t.daysLate > 7} actions={<>
      {!t.mine && <RemindButton remindedAt={t.nudgedAt} pending={remind.isPending} onRemind={() => remind.mutate()} label={`Remind ${String(t.assigneeName || "them").split(" ")[0]}`} />}
      <button type="button" className="wb-btn" disabled={tick.isPending} onClick={() => tick.mutate()}><FiCheck size={13} /> Mark done</button>
      <Link to={`${base}/sessions/${t.sessionId}`} className="wb-btn wb-btn-quiet">Check-in <FiArrowRight size={13} /></Link>
    </>}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "#111827", minWidth: 0, flex: "1 1 200px" }}><RichContent html={t.title} emptyText="—" /></div>
        <StatePill {...taskWork(t)} />
      </div>
      <RowMeta>
        <span>For {t.mine ? "you" : t.assigneeName || "—"}</span>
        <span>Due {formatDate(t.dueDate)}</span>
        <span><FiHome size={12} style={{ verticalAlign: -1 }} /> {t.hubName || "Hub"} check-in{t.checkinDate ? `, ${formatDate(t.checkinDate, { day: "numeric", month: "short" })}` : ""}</span>
        {t.nudgedAt && <span>{remindedText(t.nudgedAt)}</span>}
      </RowMeta>
    </TodoRow>
  );
}

// The Hub Check-ins to-do page (1 Dec 2026): what needs attention, most pressing first.
export default function HubTodoTab({ todo, isLoading, canManage }) {
  const base = useCheckinsBase();
  const [setUpFor, setSetUpFor] = useState(null);
  const [showAll, setShowAll] = useState({});
  if (isLoading || !todo) return <p style={{ fontSize: 13, color: "#5B6475" }}>Loading…</p>;
  const more = (key, list) => (showAll[key] ? list : list.slice(0, SHOWN));
  const moreButton = (key, list) => list.length > SHOWN && (
    <div style={{ padding: "8px 16px 12px", borderTop: "1px solid #EEF1F5" }}>
      <button type="button" className="wb-btn wb-btn-quiet" onClick={() => setShowAll((s) => ({ ...s, [key]: !s[key] }))}>{showAll[key] ? "Show fewer" : `Show all ${list.length}`}</button>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <TodoSection icon={FiEdit3} title="Your reports to write" count={todo.mine.length}
        hint="Check-ins you run (Account Manager or Training Lead) whose day has come. Write the highs, lows and resolutions."
        empty="No reports waiting for you.">
        {more("mine", todo.mine).map((s) => (
          <TodoRow key={s.id} highlight={s.daysLate > 7} actions={<Link to={`${base}/sessions/${s.id}`} className="wb-btn wb-btn-primary">Write the report <FiArrowRight size={13} /></Link>}>
            <RowTitle to={`${base}/sessions/${s.id}`} extra={<StatePill {...sessionWork(s)} />}>{s.hubName || "Hub"}</RowTitle>
            <SessionMeta s={s} />
          </TodoRow>
        ))}
        {moreButton("mine", todo.mine)}
      </TodoSection>

      {todo.isManager && (
        <TodoSection icon={FiUsers} title="Reports waiting on others" count={todo.others.length}
          hint="Check-ins that have happened whose Account Manager or Training Lead hasn't written the report. Remind them, or change who runs the hub's check-ins."
          empty="Every check-in that has happened is written up.">
          {more("others", todo.others).map((s) => <OtherReportRow key={s.id} s={s} base={base} />)}
          {moreButton("others", todo.others)}
        </TodoSection>
      )}

      <TodoSection icon={FiCheckSquare} title={todo.isManager ? "Tasks due or overdue" : "Your tasks due or overdue"} count={todo.tasks.length}
        hint="Tasks from check-ins' resolutions whose deadline has come. Mark them done, or remind the person they're for."
        empty="No task is past its deadline.">
        {more("tasks", todo.tasks).map((t) => <TaskTodoRow key={t.id} t={t} base={base} />)}
        {moreButton("tasks", todo.tasks)}
      </TodoSection>

      {todo.isManager && (
        <TodoSection icon={FiHome} title="Hubs with no check-ins" count={todo.hubs.length} tone="info"
          hint="Active hubs with no check-ins set up. A hub needs its Account Manager and Training Lead named first."
          empty="Every hub has check-ins set up.">
          {more("hubs", todo.hubs).map((h) => (
            <TodoRow key={h.id} actions={h.peopleNamed
              ? canManage && <button type="button" className="wb-btn wb-btn-primary" onClick={() => setSetUpFor(h.id)}><FiPlus size={13} /> Set up check-ins</button>
              : <Link to={`/settings/learning-hubs/${h.id}/edit`} className="wb-btn">Name their people <FiArrowRight size={13} /></Link>}>
              <RowTitle>{h.name}</RowTitle>
              <RowMeta>
                {h.peopleNamed
                  ? <span>Account Manager: {h.accountManagerName} · Training Lead: {h.trainingLeadName}</span>
                  : <span style={{ color: "#7A4F00", fontWeight: 700 }}>No {[!h.accountManagerName && "Account Manager", !h.trainingLeadName && "Training Lead"].filter(Boolean).join(" or ")} named yet</span>}
              </RowMeta>
            </TodoRow>
          ))}
          {moreButton("hubs", todo.hubs)}
        </TodoSection>
      )}
      {setUpFor && <ScheduleDialog hubId={setUpFor} onClose={() => setSetUpFor(null)} />}
    </div>
  );
}
