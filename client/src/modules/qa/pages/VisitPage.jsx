import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FiArrowLeft, FiCalendar, FiEdit2, FiMail, FiMapPin, FiMessageSquare, FiRepeat, FiSlash, FiTrendingDown, FiUser } from "react-icons/fi";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../../context/AuthContext";
import RichTextEditor from "../../assessments/components/RichTextEditor";
import RichContent, { isEmptyHtml } from "../../assessments/components/RichContent";
import { useQaMutation, useQaVisit } from "../hooks/useQa";
import { qaApi } from "../services/qaApi";
import ReviewForm from "../components/ReviewForm";
import VisitDialog from "../components/VisitDialog";
import { ReportView, ScoreHeader, SummaryParts } from "../components/Report";
import { educatorPagePath } from "../components/EducatorsTab";
import RecordStamp from "../../activity/components/RecordStamp";
import LinkedExpenses from "../../expenses/components/LinkedExpenses";
import {
  Pill, QaPageStyles, QaStyles, REVIEWER_ROLES, SUMMARY_PARTS, stateLook, ScoreBadge, T, VisitTypePill, btn, card, font, formatDate, formatDateTime, hint, todayKe, useQaBase, visitPath, workStateOf,
} from "../shared";
import { HandOverDialog } from "../components/PlanningDialogs";
import { RemindButton, StatePill, WorkbenchStyles, lateText } from "../../../components/ui/Workbench";
import { cardHeading } from "../../../theme/brand";

import { askConfirm } from "../../../components/ui/AskDialog";
// The educator's reply to their report: shown to them with an editor, to reviewers read only.
function ReplyBox({ visit, canReply }) {
  const [editing, setEditing] = useState(!visit.reply);
  const [text, setText] = useState(visit.reply || "");
  const save = useQaMutation((reply) => qaApi.saveReply(visit.id, reply), visit.reply ? "Reply updated" : "Reply sent");
  if (!canReply && !visit.reply) return null;
  return (
    <section className="qa-card" style={{ ...card, padding: "16px 20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink, display: "inline-flex", alignItems: "center", gap: 7 }}><FiMessageSquare size={15} /> {canReply ? "Your reply" : "The educator's reply"}</h2>
          {visit.repliedAt && <p style={{ margin: "2px 0 0", fontSize: 12, color: T.inkMuted }}>{formatDateTime(visit.repliedAt)}</p>}
        </div>
        {canReply && visit.reply && !editing && <button type="button" className="ci-btn" onClick={() => setEditing(true)} style={btn("secondary", { size: "sm" })}><FiEdit2 size={13} /> Change</button>}
      </div>
      {canReply && editing ? (
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "100%" }}>
          <p style={{ ...hint, margin: 0 }}>Your reviewer and supervisor read this — thank them, add context, or say what you&apos;ll do next.</p>
          <RichTextEditor value={text} onChange={setText} minHeight={100} maxHeight={300} />
          <div className="qa-actions" style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            {visit.reply && <button type="button" className="ci-btn" onClick={() => { setEditing(false); setText(visit.reply); }} style={btn("secondary")}>Cancel</button>}
            <button type="button" className="ci-btn" disabled={save.isPending || isEmptyHtml(text)} onClick={() => save.mutate(text, { onSuccess: () => setEditing(false) })} style={btn("primary", { disabled: save.isPending || isEmptyHtml(text) })}>
              {save.isPending ? "Sending…" : visit.reply ? "Save reply" : "Send reply"}
            </button>
          </div>
        </div>
      ) : (
        <RichContent html={visit.reply || ""} emptyText="No reply yet." />
      )}
    </section>
  );
}

// The side column's cards (1 Dec 2026): who is being reviewed, how they've done before, and what
// they teach around the visit — so the reviewer has it beside the form.
const railCard = { ...card, padding: "14px 16px", display: "grid", gap: 10, gridTemplateColumns: "100%" };

function EducatorCard({ visit, role }) {
  const ctx = visit.context || {};
  return (
    <section style={railCard}>
      <p style={cardHeading}><FiUser size={12} /> The educator</p>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {visit.teacherPhoto
          ? <img src={visit.teacherPhoto} alt="" style={{ width: 44, height: 44, borderRadius: "50%", objectFit: "cover" }} />
          : <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: "50%", background: "linear-gradient(135deg, #25476a, #2e7db5)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 800 }}>{visit.teacherName.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span>}
        <div style={{ minWidth: 0 }}>
          <Link to={educatorPagePath(role, visit.teacherId)} style={{ fontWeight: 800, color: T.ink, textDecoration: "none" }}>{visit.teacherName}</Link>
          {ctx.teacherEmail && <p style={{ margin: "2px 0 0", fontSize: 12, color: T.inkMuted, display: "flex", alignItems: "center", gap: 4, overflowWrap: "anywhere" }}><FiMail size={11} /> {ctx.teacherEmail}</p>}
        </div>
      </div>
      <dl style={{ margin: 0, display: "grid", gap: 6, fontSize: 12.5 }}>
        <div><dt style={{ display: "inline", color: T.inkMuted }}>Supervisor: </dt><dd style={{ display: "inline", margin: 0, fontWeight: 700, color: T.ink }}>{ctx.supervisorName || "None"}</dd></div>
        {(ctx.hubs || []).length > 0 && <div><dt style={{ display: "inline", color: T.inkMuted }}>Hubs: </dt><dd style={{ display: "inline", margin: 0, color: T.ink }}>{ctx.hubs.map((h) => h.name).join(", ")}</dd></div>}
      </dl>
    </section>
  );
}

function HistoryCard({ visit, base }) {
  const earlier = visit.earlier || [];
  const weakest = visit.context?.weakest;
  return (
    <section style={railCard}>
      <p style={cardHeading}>Earlier reports</p>
      {earlier.length === 0 ? <p style={{ ...hint, margin: 0 }}>This is their first QA visit.</p> : (
        <div style={{ display: "grid", gap: 6 }}>
          {earlier.map((e) => (
            <Link key={e.id} to={visitPath(base, e.id)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, textDecoration: "none", color: T.ink, fontSize: 12.5, padding: "6px 8px", borderRadius: 9, background: "#F8FAFC" }}>
              <span>{formatDate(e.scheduledDate, { day: "numeric", month: "short", year: "numeric" })}{e.reviewerName ? <span style={{ color: T.inkMuted }}> · {e.reviewerName}</span> : null}</span>
              <ScoreBadge score={e.score} />
            </Link>
          ))}
        </div>
      )}
      {weakest && (
        <div style={{ padding: "8px 10px", borderRadius: 10, background: "#FFF5E1", border: "1px solid #FDD89A", fontSize: 12.5, color: "#7A4F00", display: "flex", gap: 8, alignItems: "flex-start" }}>
          <FiTrendingDown size={14} style={{ flexShrink: 0, marginTop: 2 }} />
          <span><strong>Weakest area so far:</strong> {weakest.title}, {weakest.score}% across {weakest.visits === 1 ? "1 report" : `${weakest.visits} reports`}. Worth a close look this time.</span>
        </div>
      )}
    </section>
  );
}

// What the educator teaches on the visit's day (or, once that's past, what's coming up).
function DayCard({ visit }) {
  const { data } = useQuery({ queryKey: ["qa", "educator-schedule", visit.teacherId], queryFn: () => qaApi.educatorSchedule(visit.teacherId), staleTime: 60 * 1000 });
  if (!data) return null;
  const upcoming = data.upcoming || [];
  const future = visit.scheduledDate >= todayKe();
  const shown = future ? upcoming.filter((e) => e.date === visit.scheduledDate) : upcoming.filter((e) => e.kind === "class").slice(0, 3);
  return (
    <section style={railCard}>
      <p style={cardHeading}><FiCalendar size={12} /> {future ? `On ${formatDate(visit.scheduledDate, { weekday: "long", day: "numeric", month: "short" })}` : "Their next classes"}</p>
      {shown.length === 0 ? (
        <p style={{ ...hint, margin: 0 }}>{future ? "No class that day. Change the visit to a day they teach to see them in class." : "Nothing on their timetable in the next four weeks."}</p>
      ) : shown.map((e, i) => (
        <div key={`${e.date}${e.startTime}${i}`} style={{ fontSize: 12.5, color: T.ink, display: "grid", gap: 2 }}>
          <strong>{future ? "" : `${formatDate(e.date, { weekday: "short", day: "numeric", month: "short" })} · `}{e.startTime ? `${e.startTime}–${e.endTime} · ` : ""}{e.title}</strong>
          {(e.hubName || e.roomName) && <span style={{ color: T.inkMuted }}>{[e.hubName, e.roomName].filter(Boolean).join(" · ")}</span>}
        </div>
      ))}
    </section>
  );
}

// One QA visit. Reviewers (an admin, the visit's reviewer, the educator's supervisor) fill in and
// send the review, correct it later, move or cancel the visit; someone else's overdue review can be
// reminded or handed over. Laid out in two columns from 1100px (1 Dec 2026): the review on the
// left (its Save / Send in a bar fixed to the bottom of the screen), the educator's context on the
// right. The educator reads the report and replies; before that, an announced visit shows when it
// is. The hub sees a summary of the report.
export default function VisitPage() {
  const { id } = useParams();
  const base = useQaBase();
  const { user } = useAuth();
  const { data: visit, isLoading, isError, error } = useQaVisit(id);
  const [editingReport, setEditingReport] = useState(false);
  const [changing, setChanging] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const save = useQaMutation((body) => qaApi.saveReview(id, body), (r, body) => (body.submit && !editingReport ? `Report sent to ${r.teacherName}` : editingReport ? "Report updated" : "Review saved — finish it any time"));
  const cancel = useQaMutation(() => qaApi.cancelVisit(id), "Visit cancelled");
  const remind = useQaMutation(() => qaApi.remindReviewer(id), (r) => (r.alreadyToday ? "Already reminded today" : `${visit?.reviewerName || "The reviewer"} has been reminded`));

  const isReviewer = REVIEWER_ROLES.includes(user?.role);
  const isEducator = user?.role === "teacher";
  const backLabel = isReviewer ? "Quality Assurance" : "QA Reviews";

  if (isLoading) return <p style={{ ...hint, fontFamily: font }}>Loading…</p>;
  if (isError || !visit) {
    return (
      <div style={{ fontFamily: font }}>
        <Link to={base} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: T.accentMid, textDecoration: "none" }}><FiArrowLeft size={14} /> {backLabel}</Link>
        <p style={{ marginTop: 14, color: "#B91C1C", fontSize: 14 }}>{error?.message || "This visit couldn't be found."}</p>
      </div>
    );
  }

  const p = visit.permissions || {};
  const submitted = visit.state === "submitted";
  const cancelled = visit.state === "cancelled";
  const onSave = (body, onError) => save.mutate(body, { onSuccess: () => setEditingReport(false), onError });
  const someoneElses = isReviewer && p.canEdit && visit.state === "due" && visit.reviewerId && visit.reviewerId !== user?.id;
  const workState = isReviewer ? workStateOf(visit) : null;

  const main = (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
      {cancelled && <section className="qa-card" style={{ ...card, padding: "16px 20px" }}><p style={{ ...hint, margin: 0, fontSize: 13 }}>This visit was cancelled.</p></section>}

      {/* Reviewers: the form until it's sent (or while correcting), then the report. */}
      {isReviewer && !cancelled && ((!submitted && p.canReview) || editingReport) && (
        <ReviewForm key={editingReport ? "correct" : "review"} visit={visit} onSave={onSave} saving={save.isPending} sent={editingReport} onCancel={() => setEditingReport(false)} />
      )}
      {isReviewer && !submitted && !cancelled && !p.canReview && (
        <section className="qa-card" style={{ ...card, padding: "16px 20px" }}><p style={{ ...hint, margin: 0, fontSize: 13 }}>Waiting for {visit.reviewerName || "the reviewer"} to send the report.</p></section>
      )}
      {isReviewer && submitted && !editingReport && <section className="qa-card" style={{ ...card, padding: "18px 20px" }}><ReportView visit={visit} /></section>}

      {/* The educator: the report, or when the announced visit is. */}
      {isEducator && !submitted && (
        <section className="qa-card" style={{ ...card, padding: "18px 20px" }}>
          <p style={{ margin: 0, fontSize: 14, color: T.ink, lineHeight: 1.6 }}>
            {visit.reviewerName || "Your supervisor"} will visit{visit.hubName ? ` you at ${visit.hubName}` : ""} on <strong>{formatDate(visit.scheduledDate)}</strong>
            {visit.templateName ? <> to look at how your classes are going ({visit.templateName}).</> : " to look at how your classes are going."}
          </p>
          <p style={{ ...hint, marginTop: 8 }}>Teach as you normally would. Once the visit is done you&apos;ll get the report here, and can reply to it.</p>
        </section>
      )}
      {isEducator && submitted && <section className="qa-card" style={{ ...card, padding: "18px 20px" }}><ReportView visit={visit} /></section>}

      {/* The hub: a summary only. */}
      {!isReviewer && !isEducator && submitted && (
        <section className="qa-card" style={{ ...card, padding: "18px 20px", display: "grid", gap: 18, gridTemplateColumns: "100%" }}>
          <ScoreHeader score={visit.score} sectionScores={visit.sectionScores} />
          <div style={{ borderTop: "1px solid #F3F4F6", paddingTop: 14 }}>
            <SummaryParts summary={visit.summary} parts={SUMMARY_PARTS.filter((part) => part.key !== "remarks")} />
          </div>
          <p style={{ ...hint, margin: 0 }}>A summary of the report. The educator and their supervisor have the full report.</p>
        </section>
      )}
      {!isReviewer && !isEducator && !submitted && (
        <section className="qa-card" style={{ ...card, padding: "18px 20px" }}>
          <p style={{ margin: 0, fontSize: 14, color: T.ink }}>{visit.reviewerName || "A supervisor"} will visit {visit.teacherName} on <strong>{formatDate(visit.scheduledDate)}</strong>. A summary of the report shows here once it&apos;s sent.</p>
        </section>
      )}

      {submitted && (isEducator || isReviewer) && <ReplyBox key={visit.repliedAt || "none"} visit={visit} canReply={isEducator && p.canReply} />}
    </div>
  );

  return (
    <div className="qa-page wb" style={{ fontFamily: font, width: "100%", minWidth: 0 }}>
      <QaStyles />
      <QaPageStyles />
      <WorkbenchStyles />
      <Link to={base} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: T.accentMid, textDecoration: "none", alignSelf: "flex-start" }}><FiArrowLeft size={14} /> {backLabel}</Link>

      <section className="qa-card" style={{ ...card, padding: "18px 20px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h1 className="qa-title" style={{ margin: 0, fontSize: 20, fontWeight: 900, color: T.ink, minWidth: 0 }}>
                {isEducator ? `QA visit — ${formatDate(visit.scheduledDate)}` : isReviewer ? <Link to={educatorPagePath(user?.role, visit.teacherId)} style={{ color: "inherit", textDecoration: "none" }}>{visit.teacherName}</Link> : visit.teacherName}
              </h1>
              {isReviewer
                ? <StatePill state={workState} label={workState === "overdue" && visit.daysLate ? `Overdue · ${lateText(visit.daysLate)}` : undefined} />
                : <Pill look={stateLook(visit.state, user?.role)} />}
              <VisitTypePill type={visit.visitType} />
            </div>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 8, fontSize: 13, color: T.inkMuted }}>
              {!isEducator && <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiCalendar size={13} />{formatDate(visit.scheduledDate)}</span>}
              {visit.hubName && <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiMapPin size={13} />{visit.hubName}</span>}
              {visit.reviewerName && <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiUser size={13} />{visit.reviewerName}</span>}
              {visit.templateName && <span>{visit.templateName}</span>}
            </div>
            {submitted && visit.submittedAt && <p style={{ margin: "6px 0 0", fontSize: 12, color: T.inkMuted }}>Report sent {formatDateTime(visit.submittedAt)}</p>}
          </div>
          {isReviewer && p.canEdit && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {someoneElses && <RemindButton remindedAt={visit.reviewerRemindedAt} pending={remind.isPending} onRemind={() => remind.mutate()} label={`Remind ${String(visit.reviewerName || "them").split(" ")[0]}`} />}
              {someoneElses && <button type="button" className="wb-btn" onClick={() => setHandingOver(true)}><FiRepeat size={13} /> Hand over</button>}
              <button type="button" className="ci-btn" onClick={() => setChanging(true)} style={btn("secondary", { size: "sm" })}><FiEdit2 size={13} /> Change visit</button>
              <button type="button" className="ci-btn" disabled={cancel.isPending} onClick={async () => { if (await askConfirm({ title: `Cancel this visit to ${visit.teacherName}?`, message: visit.started ? "The review written so far is kept with it, but it won't be sent." : "", confirmLabel: "Cancel visit", cancelLabel: "Keep it", tone: "danger" })) cancel.mutate(); }} style={btn("danger", { size: "sm", disabled: cancel.isPending })}><FiSlash size={13} /> Cancel visit</button>
            </div>
          )}
          {isReviewer && submitted && p.canReview && !editingReport && (
            <button type="button" className="ci-btn" onClick={() => setEditingReport(true)} style={btn("secondary", { size: "sm" })}><FiEdit2 size={13} /> Correct the report</button>
          )}
        </div>
      </section>

      {isReviewer ? (
        <div className="wb-two">
          {main}
          <aside className="wb-rail" aria-label="About this educator">
            <EducatorCard visit={visit} role={user?.role} />
            <HistoryCard visit={visit} base={base} />
            {!submitted && !cancelled && <DayCard visit={visit} />}
            {/* Who created it, who changed it last (admin side only — modules/activity). */}
            <RecordStamp type="qa_visits" id={id} />
            <LinkedExpenses type="qa_visit" id={id} />
          </aside>
        </div>
      ) : main}

      {changing && <VisitDialog visit={visit} onClose={() => setChanging(false)} />}
      {handingOver && <HandOverDialog visit={visit} onClose={() => setHandingOver(false)} />}
    </div>
  );
}
