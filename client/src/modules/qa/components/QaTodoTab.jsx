import { useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiCalendar, FiClipboard, FiMapPin, FiMessageSquare, FiPlus, FiRepeat, FiUserCheck, FiUsers } from "react-icons/fi";
import { useAuth } from "../../../context/AuthContext";
import { useQaMutation } from "../hooks/useQa";
import { qaApi } from "../services/qaApi";
import VisitDialog from "./VisitDialog";
import { BulkPlanDialog, HandOverDialog } from "./PlanningDialogs";
import { educatorPagePath } from "./EducatorsTab";
import { ScoreBadge, VisitTypePill, formatDate, formatDateTime, useQaBase, visitPath, workStateOf } from "../shared";
import { RemindButton, RowMeta, RowTitle, StatePill, TodoRow, TodoSection, lateText, plural } from "../../../components/ui/Workbench";

const SHOWN = 8;

function VisitMeta({ v, showReviewer = false }) {
  return (
    <RowMeta>
      <span><FiCalendar size={12} style={{ verticalAlign: -1 }} /> {formatDate(v.scheduledDate)}</span>
      {v.hubName && <span><FiMapPin size={12} style={{ verticalAlign: -1 }} /> {v.hubName}</span>}
      {showReviewer && <span><FiUserCheck size={12} style={{ verticalAlign: -1 }} /> {v.reviewerName || "Nobody yet"}</span>}
      {v.templateName && <span>{v.templateName}</span>}
      {v.started && <span style={{ fontWeight: 700 }}>Review started</span>}
    </RowMeta>
  );
}

function StateWithLate({ v }) {
  const state = workStateOf(v);
  return <StatePill state={state} label={state === "overdue" ? `Overdue · ${lateText(v.daysLate)}` : undefined} />;
}

// One review waiting on someone else: remind them, or hand it over.
function OtherReviewRow({ v, onHandOver }) {
  const base = useQaBase();
  const remind = useQaMutation(() => qaApi.remindReviewer(v.id), (r) => (r.alreadyToday ? `${v.reviewerName} was already reminded today` : `${v.reviewerName} has been reminded`));
  return (
    <TodoRow highlight={v.daysLate > 7} actions={<>
      <RemindButton remindedAt={v.reviewerRemindedAt} pending={remind.isPending} onRemind={() => remind.mutate()} label={`Remind ${String(v.reviewerName || "them").split(" ")[0]}`} />
      <button type="button" className="wb-btn" onClick={() => onHandOver(v)}><FiRepeat size={13} /> Hand over</button>
      <Link to={visitPath(base, v.id)} className="wb-btn wb-btn-quiet">Open <FiArrowRight size={13} /></Link>
    </>}>
      <RowTitle to={visitPath(base, v.id)} extra={<><StateWithLate v={v} /><VisitTypePill type={v.visitType} /></>}>{v.teacherName}</RowTitle>
      <VisitMeta v={v} showReviewer />
    </TodoRow>
  );
}

// The reviewer's to-do page (1 Dec 2026): what needs them, most pressing first, each with its action.
export default function QaTodoTab({ todo, isLoading }) {
  const base = useQaBase();
  const { user } = useAuth();
  const [handOver, setHandOver] = useState(null);
  const [planFor, setPlanFor] = useState(null);
  const [bulk, setBulk] = useState(null);
  const [showAll, setShowAll] = useState({});
  if (isLoading || !todo) return <p style={{ fontSize: 13, color: "#5B6475" }}>Loading…</p>;
  const { reviews, needVisit, replies } = todo;
  const more = (key, list) => (showAll[key] ? list : list.slice(0, SHOWN));
  const moreButton = (key, list) => list.length > SHOWN && (
    <div style={{ padding: "8px 16px 12px", borderTop: "1px solid #EEF1F5" }}>
      <button type="button" className="wb-btn wb-btn-quiet" onClick={() => setShowAll((s) => ({ ...s, [key]: !s[key] }))}>{showAll[key] ? "Show fewer" : `Show all ${list.length}`}</button>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <TodoSection icon={FiClipboard} title="Your reviews to write" count={reviews.mine.length}
        hint="Visits of yours whose day has come. Fill in the review and send it."
        empty="No reviews waiting for you.">
        {more("mine", reviews.mine).map((v) => (
          <TodoRow key={v.id} highlight={v.daysLate > 7} actions={<Link to={visitPath(base, v.id)} className="wb-btn wb-btn-primary">{v.started ? "Finish the review" : "Write the review"} <FiArrowRight size={13} /></Link>}>
            <RowTitle to={visitPath(base, v.id)} extra={<><StateWithLate v={v} /><VisitTypePill type={v.visitType} /></>}>{v.teacherName}</RowTitle>
            <VisitMeta v={v} />
          </TodoRow>
        ))}
        {moreButton("mine", reviews.mine)}
      </TodoSection>

      {(user?.role !== "supervisor" || reviews.others.length > 0) && (
        <TodoSection icon={FiUserCheck} title="Waiting on other reviewers" count={reviews.others.length}
          hint="Reviews someone else is doing whose day has come. Remind them, or hand the review to someone who can do it."
          empty="Every other reviewer is up to date.">
          {more("others", reviews.others).map((v) => <OtherReviewRow key={v.id} v={v} onHandOver={setHandOver} />)}
          {moreButton("others", reviews.others)}
        </TodoSection>
      )}

      <TodoSection icon={FiUsers} title="Educators who need a visit" count={needVisit.length}
        hint={`No visit planned and no report in the last ${todo.needsVisitDays} days (or never).`}
        empty="Every educator has a recent report or a visit planned."
        action={needVisit.length > 1 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="wb-btn" onClick={() => setBulk({ mode: "schedule", list: needVisit.slice(0, 100) })}><FiRepeat size={13} /> Regular visits for all</button>
            <button type="button" className="wb-btn wb-btn-primary" onClick={() => setBulk({ mode: "visit", list: needVisit.slice(0, 100) })}><FiPlus size={13} /> Plan visits for all {Math.min(needVisit.length, 100)}</button>
          </div>
        )}>
        {more("need", needVisit).map((e) => (
          <TodoRow key={e.id} actions={<>
            <button type="button" className="wb-btn wb-btn-primary" onClick={() => setPlanFor(e.id)}><FiPlus size={13} /> Plan a visit</button>
            <Link to={educatorPagePath(user?.role, e.id)} className="wb-btn wb-btn-quiet">Profile <FiArrowRight size={13} /></Link>
          </>}>
            <RowTitle to={educatorPagePath(user?.role, e.id)} extra={e.lastReport?.score != null ? <ScoreBadge score={e.lastReport.score} /> : null}>{e.name}</RowTitle>
            <RowMeta>
              <span>{e.lastReport ? `Last report ${formatDate(e.lastReport.date)} · ${plural(e.daysSinceReport, "day")} ago` : "Never visited"}</span>
              {e.hubs.length > 0 && <span><FiMapPin size={12} style={{ verticalAlign: -1 }} /> {e.hubs.map((h) => h.name).join(", ")}</span>}
              {e.supervisorName ? <span>Supervisor: {e.supervisorName}</span> : <span style={{ color: "#7A4F00", fontWeight: 700 }}>No supervisor</span>}
            </RowMeta>
          </TodoRow>
        ))}
        {moreButton("need", needVisit)}
      </TodoSection>

      <TodoSection icon={FiMessageSquare} title="Replies from educators" count={replies.length} tone="info"
        hint="Educators who replied to a report in the last two weeks."
        empty="No new replies.">
        {replies.map((v) => (
          <TodoRow key={v.id} actions={<Link to={visitPath(base, v.id)} className="wb-btn">Read <FiArrowRight size={13} /></Link>}>
            <RowTitle to={visitPath(base, v.id)} extra={<ScoreBadge score={v.score} />}>{v.teacherName}</RowTitle>
            <RowMeta>
              <span>Replied {formatDateTime(v.repliedAt)}</span>
              <span>Visit {formatDate(v.scheduledDate)}</span>
              {v.reviewerName && <span>Reviewed by {v.reviewerName}</span>}
            </RowMeta>
          </TodoRow>
        ))}
      </TodoSection>

      {handOver && <HandOverDialog visit={handOver} onClose={() => setHandOver(null)} />}
      {planFor && <VisitDialog teacherId={planFor} onClose={() => setPlanFor(null)} />}
      {bulk && <BulkPlanDialog educators={bulk.list} mode={bulk.mode} onClose={() => setBulk(null)} />}
    </div>
  );
}
