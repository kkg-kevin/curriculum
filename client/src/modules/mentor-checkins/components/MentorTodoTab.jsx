import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiCalendar, FiCheckCircle, FiEdit3, FiLayers, FiPlus, FiThumbsUp, FiUserX, FiZap } from "react-icons/fi";
import { useMentorMutation } from "../hooks/useMentorCheckins";
import { mentorCheckinsApi } from "../services/mentorCheckinsApi";
import MeetingActions, { reminderFor } from "./MeetingActions";
import { childNames, formatDate, workLabelOf, workStateOf } from "../shared";
import { RowMeta, RowTitle, StatePill, TodoRow, TodoSection, plural, remindedText } from "../../../components/ui/Workbench";

const SHOWN = 8;

function MeetingMeta({ m, extra }) {
  return (
    <RowMeta>
      <span><FiCalendar size={12} style={{ verticalAlign: -1 }} /> {formatDate(m.date, { weekday: "short", day: "numeric", month: "short" })} · {m.startTime}</span>
      <span>{m.className}{m.hubName ? ` · ${m.hubName}` : ""}</span>
      <span>{(m.educatorNames || []).join(", ") || "No educator"}</span>
      {extra}
    </RowMeta>
  );
}

function MeetingRow({ m, base, canManage, extra }) {
  const target = reminderFor(m);
  const reminded = target ? remindedText(target.remindedAt) : null;
  return (
    <TodoRow highlight={m.daysLate > 7} actions={<>
      <MeetingActions m={m} canManage={canManage} />
      <Link to={`${base}/meetings/${m.id}`} className="wb-btn wb-btn-quiet">Open <FiArrowRight size={13} /></Link>
    </>}>
      <RowTitle to={`${base}/meetings/${m.id}`} extra={<StatePill state={workStateOf(m)} label={workLabelOf(m)} />}>{m.parentName} · {childNames(m)}</RowTitle>
      <MeetingMeta m={m} extra={<>{extra}{reminded && <span>{reminded}</span>}</>} />
    </TodoRow>
  );
}

// "Remind about all N" for one educator's overdue reports — one press, each reminded once today.
function RemindAll({ meetings }) {
  const pending = meetings.filter((m) => !remindedText(m.educatorsRemindedAt)?.endsWith("today"));
  const all = useMentorMutation(async () => { for (const m of pending) await mentorCheckinsApi.remind(m.id); }, `Reminded about ${plural(pending.length, "report")}`);
  if (pending.length < 2) return null;
  return <button type="button" className="wb-btn" disabled={all.isPending} onClick={() => all.mutate()}>{all.isPending ? "Sending…" : `Remind about all ${pending.length}`}</button>;
}

// The managers' to-do page (1 Dec 2026): what needs the team, most pressing first.
export default function MentorTodoTab({ todo, isLoading, base, canManage }) {
  const [showAll, setShowAll] = useState({});
  // Overdue reports, by educator (a check-in with two educators shows under the first).
  const byEducator = useMemo(() => {
    const map = new Map();
    for (const m of todo?.reports || []) {
      const name = (m.educatorNames || [])[0] || "No educator";
      (map.get(name) || map.set(name, []).get(name)).push(m);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }, [todo]);
  if (isLoading || !todo) return <p style={{ fontSize: 13, color: "#5B6475" }}>Loading…</p>;
  const more = (key, list) => (showAll[key] ? list : list.slice(0, SHOWN));
  const moreButton = (key, list) => list.length > SHOWN && (
    <div style={{ padding: "8px 16px 12px", borderTop: "1px solid #EEF1F5" }}>
      <button type="button" className="wb-btn wb-btn-quiet" onClick={() => setShowAll((s) => ({ ...s, [key]: !s[key] }))}>{showAll[key] ? "Show fewer" : `Show all ${list.length}`}</button>
    </div>
  );

  const auto = todo.auto || { problems: [], recent: [], recentMeetings: 0 };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Automatic check-ins (1 Dec 2026): what their rules couldn't do, then what they set up lately. */}
      {auto.problems.length > 0 && (
        <TodoSection icon={FiZap} title="Automatic check-ins that need you" count={auto.problems.length}
          hint="A rule reached its session for these but couldn't set the check-ins up. Fix what it says and it tries again every hour.">
          {more("auto", auto.problems).map((p) => (
            <TodoRow key={p.id} actions={<>
              {p.roundId && <Link to={`${base}/rounds/${p.roundId}`} className="wb-btn">Check-ins <FiArrowRight size={13} /></Link>}
              <Link to={`${base}?tab=auto`} className="wb-btn wb-btn-quiet">The rule <FiArrowRight size={13} /></Link>
            </>}>
              <RowTitle extra={<StatePill state="overdue" label={p.state === "moved" ? "Session moved" : "Needs you"} />}>{p.learnerName ? `${p.learnerName} · ${p.className}` : p.className}</RowTitle>
              <RowMeta><span>{p.courseName}</span>{p.hubName && <span>{p.hubName}</span>}<span style={{ color: "#7A4F00", fontWeight: 700 }}>{p.note}</span></RowMeta>
            </TodoRow>
          ))}
          {moreButton("auto", auto.problems)}
        </TodoSection>
      )}
      {(auto.recent.length > 0 || auto.recentMeetings > 0) && (
        <TodoSection icon={FiZap} title="Set up automatically this week" count={auto.recent.length + auto.recentMeetings} tone="info"
          hint="Rounds and family check-ins your rules set up in the last 7 days. The families and educators have been told; change any of them before they start.">
          {auto.recent.map((r) => (
            <TodoRow key={r.roundId} actions={<Link to={`${base}/rounds/${r.roundId}`} className="wb-btn">Open <FiArrowRight size={13} /></Link>}>
              <RowTitle to={`${base}/rounds/${r.roundId}`}>{r.className}</RowTitle>
              <RowMeta><span>{r.hubName}</span><span>{plural(r.families, "family", "families")}</span><span>{formatDate(r.windowStart, { day: "numeric", month: "short" })} – {formatDate(r.windowEnd, { day: "numeric", month: "short" })}</span></RowMeta>
            </TodoRow>
          ))}
          {auto.recentMeetings > 0 && (
            <TodoRow actions={<Link to={`${base}?tab=auto`} className="wb-btn">See them <FiArrowRight size={13} /></Link>}>
              <RowTitle>{plural(auto.recentMeetings, "family check-in")} booked as learners reached their session</RowTitle>
            </TodoRow>
          )}
        </TodoSection>
      )}
      <TodoSection icon={FiEdit3} title="Reports overdue" count={todo.reports.length}
        hint="Check-ins that have happened with no report yet — grouped by educator. Remind them, or mark one missed if it didn't happen."
        empty="Every check-in that has happened is written up.">
        {byEducator.map(([name, list]) => (
          <div key={name}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#F5F8FC", borderTop: "1px solid #EEF1F5", flexWrap: "wrap" }}>
              <strong style={{ fontSize: 13, color: "#111827", flex: 1 }}>{name} <span style={{ fontWeight: 600, color: "#5B6475" }}>· {plural(list.length, "report")} to write</span></strong>
              {canManage && <RemindAll meetings={list} />}
            </div>
            {list.map((m) => <MeetingRow key={m.id} m={m} base={base} canManage={canManage} />)}
          </div>
        ))}
      </TodoSection>

      <TodoSection icon={FiCheckCircle} title="Families who haven't confirmed" count={todo.unconfirmed.length}
        hint={`Check-ins in the next ${todo.nudgeDays.confirm} days the parent hasn't confirmed. Remind them, or move the time.`}
        empty="Every family coming up this week has confirmed.">
        {more("confirm", todo.unconfirmed).map((m) => <MeetingRow key={m.id} m={m} base={base} canManage={canManage} />)}
        {moreButton("confirm", todo.unconfirmed)}
      </TodoSection>

      <TodoSection icon={FiThumbsUp} title="Reports waiting on parents" count={todo.withParent.length}
        hint={`Reports with the parent ${todo.nudgeDays.approve}+ days without being approved.`}
        empty="No report has been waiting long.">
        {more("approve", todo.withParent).map((m) => <MeetingRow key={m.id} m={m} base={base} canManage={canManage} extra={m.reportSubmittedAt ? <span>Written {formatDate(m.reportSubmittedAt, { day: "numeric", month: "short" })}</span> : null} />)}
        {moreButton("approve", todo.withParent)}
      </TodoSection>

      <TodoSection icon={FiUserX} title="Missed check-ins" count={todo.missed.length} tone="info"
        hint="Check-ins that didn't happen. Rebook them onto a new time, or leave them."
        empty="None missed.">
        {more("missed", todo.missed).map((m) => <MeetingRow key={m.id} m={m} base={base} canManage={canManage} />)}
        {moreButton("missed", todo.missed)}
      </TodoSection>

      <TodoSection icon={FiLayers} title="Classes with no check-ins lately" count={todo.classesWithoutTotal} tone="info"
        hint={`Classes with learners and no parent check-ins in the last ${todo.nudgeDays.quiet} days, and none planned.`}
        empty="Every class has had check-ins recently.">
        {more("classes", todo.classesWithout).map((c) => (
          <TodoRow key={c.classId} actions={canManage && <Link to={`${base}/rounds/new?hubId=${c.hubId}&classId=${c.classId}`} className="wb-btn wb-btn-primary"><FiPlus size={13} /> Set up check-ins</Link>}>
            <RowTitle>{c.className}</RowTitle>
            <RowMeta>
              <span>{c.hubName}</span>
              <span>{plural(c.learnerCount, "learner")}</span>
              <span>{c.lastCheckinsEnded ? `Last check-ins ended ${formatDate(c.lastCheckinsEnded, { day: "numeric", month: "short", year: "numeric" })}` : "Never had check-ins"}</span>
            </RowMeta>
          </TodoRow>
        ))}
        {moreButton("classes", todo.classesWithout)}
      </TodoSection>
    </div>
  );
}
