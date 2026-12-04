import { useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { FiArrowLeft, FiDollarSign, FiFileText, FiInfo, FiLayers, FiUsers } from "react-icons/fi";
import { useMyClaimCourse, useWithdrawClaim } from "../../claims/hooks/useClaims";
import { CourseStagePill, LocationChip, ProgressBar, ProgressRing, T, cardStyle, formatMoney, moduleLabel, primaryButton, rateDetail, unitsLabel } from "../../claims/shared";
import SessionEvidence from "../../claims/components/SessionEvidence";
import ClaimCard from "../../claims/components/ClaimCard";
import RequestPaymentModal from "../../claims/components/RequestPaymentModal";

import { askConfirm } from "../../../components/ui/AskDialog";
// One course's claims: what it pays, its modules (a course with two or more modules is claimed
// one module at a time, 4 Dec 2026 — server claim.rules.js; a course with one module is claimed
// whole), the chosen module's sessions with every student's records, its payment request and the
// history of the claims already made.

// Which unit to open on: the one named in the address (a "ready to claim" notice), else the first
// that can be claimed, else one being reviewed, else the first not yet paid.
function firstUnit(units, wanted) {
  return units.find((u) => u.key === wanted)
    || units.find((u) => u.canRequestFull || u.canRequestAdvance)
    || units.find((u) => u.stage === "in_review")
    || units.find((u) => u.stage !== "paid" && u.sessionsTotal > 0)
    || units[0];
}

const unitName = (unit) => (unit.whole ? "Whole course" : moduleLabel(unit));

// One module (or the whole course) in the list: progress, value, what's been claimed, and the
// way to claim it.
function UnitRow({ unit, money, selected, onSelect, onRequest }) {
  const percent = unit.sessionsTotal > 0 ? Math.round((unit.sessionsDelivered / unit.sessionsTotal) * 100) : 0;
  const canRequest = unit.canRequestFull || unit.canRequestAdvance;
  const reason = unit.canRequestFull ? null : unit.fullBlocked;
  const label = unit.canRequestFull ? (unit.topUp ? "Claim added sessions" : "Request payment") : "Request advance";
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); } }}
      className="claim-unit-row"
      style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", padding: "14px 16px", borderRadius: 12, cursor: "pointer", background: selected ? T.tintBg : "#fff", border: `${selected ? 2 : 1}px solid ${selected ? T.accent : T.border}` }}
    >
      <div style={{ flex: "2 1 220px", minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 14.5, fontWeight: 800, color: T.ink }}>{unitName(unit)}</span>
          <CourseStagePill stage={unit.stage} size="small" />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
          <div style={{ flex: 1, maxWidth: 220 }}><ProgressBar percent={percent} /></div>
          <span style={{ fontSize: 12, fontWeight: 700, color: T.inkMuted, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{unit.sessionsDelivered}/{unit.sessionsTotal} sessions</span>
        </div>
      </div>
      <div style={{ flex: "1 1 150px", minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.accent, fontVariantNumeric: "tabular-nums" }}>{money(unit.value)}</p>
        <p style={{ margin: "2px 0 0", fontSize: 11.5, color: T.inkMuted }}>
          {unit.claimedAmount > 0 ? `${money(unit.claimedAmount)} claimed${unit.paidAmount > 0 ? `, ${money(unit.paidAmount)} paid` : ""}` : unit.earnedAmount > 0 ? `${money(unit.earnedAmount)} earned so far` : "Nothing claimed yet"}
        </p>
      </div>
      <div style={{ flex: "1 1 170px", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, minWidth: 0 }}>
        {canRequest ? (
          <button type="button" onClick={(e) => { e.stopPropagation(); onRequest(); }} style={{ ...primaryButton(false), padding: "9px 14px", fontSize: 12.5 }}>
            <FiDollarSign size={14} /> {label}
          </button>
        ) : reason ? (
          <span style={{ fontSize: 11.5, color: T.inkMuted, textAlign: "right", lineHeight: 1.4 }}>{reason}</span>
        ) : null}
      </div>
    </div>
  );
}

function Evidence({ label, done, of, empty }) {
  const complete = of > 0 && done >= of;
  return (
    <div style={{ flex: "1 1 130px", minWidth: 0 }}>
      <p style={{ margin: 0, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: T.inkMuted }}>{label}</p>
      <p style={{ margin: "4px 0 0", fontSize: 15, fontWeight: 800, color: of === 0 ? T.inkFaint : complete ? "#047857" : T.ink, fontVariantNumeric: "tabular-nums" }}>{of === 0 ? empty : `${done}/${of}`}</p>
    </div>
  );
}

export default function ClaimCoursePage() {
  const { classId, courseId } = useParams();
  const navigate = useNavigate();
  const { data: course, isLoading, isError, error } = useMyClaimCourse(classId, courseId);
  const { hubs = [], selectedHubId, setSelectedHubId } = useOutletContext() || {};
  // Opened from a link (a notification, say) for a course at another hub: the hub picker moves to
  // this course's hub, so it always names where you are. (Picking a hub here goes to that hub's
  // claims — TeacherPortalLayout.)
  const courseHubId = course?.hub?.id;
  useEffect(() => {
    if (courseHubId && courseHubId !== selectedHubId && hubs.some((h) => h.id === courseHubId)) setSelectedHubId?.(courseHubId);
  }, [courseHubId, selectedHubId, hubs, setSelectedHubId]);
  const withdraw = useWithdrawClaim();
  const [requesting, setRequesting] = useState(null); // the unit key being claimed
  const [searchParams, setSearchParams] = useSearchParams();
  const units = useMemo(() => course?.units || [], [course]);
  const selected = firstUnit(units, searchParams.get("module")) || null;
  const selectUnit = (key) => setSearchParams((params) => { const next = new URLSearchParams(params); next.set("module", key); return next; }, { replace: true });

  const back = (
    <button type="button" onClick={() => navigate("/teacher-portal/claims")} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: 0, border: "none", background: "none", color: T.inkMuted, fontSize: 13, fontWeight: 600, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
      <FiArrowLeft size={15} /> Payments
    </button>
  );

  if (isLoading) return <div style={{ fontFamily: "Inter, sans-serif" }}>{back}<p style={{ color: T.inkMuted, fontSize: 14, padding: "40px 0", textAlign: "center" }}>Loading this course…</p></div>;
  if (isError) {
    return (
      <div style={{ fontFamily: "Inter, sans-serif", display: "flex", flexDirection: "column", gap: 14 }}>
        {back}
        <div style={{ ...cardStyle, padding: "40px 24px", textAlign: "center" }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#B91C1C" }}>This course couldn't be loaded</p>
          <p style={{ margin: "6px 0 0", fontSize: 12.5, color: T.inkMuted }}>{error?.message}</p>
        </div>
      </div>
    );
  }

  const money = (value) => formatMoney(value, course.currency);
  const percent = course.sessionsTotal > 0 ? Math.round((course.sessionsDelivered / course.sessionsTotal) * 100) : 0;
  const byModule = course.byModule;
  const evidence = selected?.evidence || course.evidence;
  const selectedName = selected ? unitName(selected) : null;
  // The chosen module's sessions and claims. Claims for the whole course from before module
  // claims show under every module.
  const shownCourse = selected && byModule ? { ...course, sessions: course.sessions.filter((s) => s.unitKey === selected.key) } : course;
  const shownClaims = selected && byModule ? course.claims.filter((c) => (c.moduleId || "course") === selected.key || !c.moduleId) : course.claims;

  const onWithdraw = async (claim) => {
    if (!(await askConfirm({ title: "Withdraw this payment request?", message: "You can send a new one afterwards.", confirmLabel: "Withdraw", tone: "danger" }))) return;
    try {
      await withdraw.mutateAsync(claim.id);
      toast.success("Payment request withdrawn");
    } catch (err) {
      toast.error(err.message || "Could not withdraw the request");
    }
  };

  return (
    <div style={{ fontFamily: "Inter, sans-serif", display: "flex", flexDirection: "column", gap: 16 }}>
      {back}

      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 900, color: T.ink, letterSpacing: "-0.4px" }}>{course.courseName}</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
            <LocationChip hub={course.hub} />
            <span style={{ fontSize: 13, color: T.inkMuted }}>{[course.className, course.hub?.name].filter(Boolean).join(" · ")}</span>
          </div>
        </div>
        <CourseStagePill stage={course.stage} />
      </div>

      <div style={{ ...cardStyle, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 1, background: T.border, overflow: "hidden" }}>
        <div style={{ padding: 20, display: "flex", alignItems: "center", gap: 16, background: "#fff" }}>
          <ProgressRing percent={percent} />
          <div>
            <p style={{ margin: 0, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: T.inkMuted }}>Course progress</p>
            <p style={{ margin: "4px 0 0", fontSize: 16, fontWeight: 800, color: T.ink }}>{course.sessionsDelivered}/{course.sessionsTotal} sessions</p>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8, padding: "4px 10px", borderRadius: 999, background: T.tintBg, color: T.accent, fontSize: 12, fontWeight: 700 }}>
              <FiUsers size={12} /> {course.learners.length} {course.learners.length === 1 ? "student" : "students"}
            </span>
          </div>
        </div>

        <div style={{ padding: 20, background: "#fff" }}>
          <p style={{ margin: 0, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: T.inkMuted }}>Course value</p>
          <p style={{ margin: "4px 0 0", fontSize: 26, fontWeight: 900, color: T.accent, letterSpacing: "-0.5px", fontVariantNumeric: "tabular-nums" }}>{money(course.courseAmount)}</p>
          <p style={{ margin: "2px 0 0", fontSize: 12, color: T.inkMuted }}>{unitsLabel(course.unitsTotal ?? course.sessionsTotal, course.rateType)} × {rateDetail(course)} · {money(course.earnedAmount)} earned so far
            {course.rateOptions?.length > 1 && " · you can claim another way when you request payment"}</p>
          <div style={{ display: "flex", gap: 18, marginTop: 12 }}>
            <div>
              <p style={{ margin: 0, fontSize: 11, color: T.inkMuted }}>Claimed</p>
              <p style={{ margin: "2px 0 0", fontSize: 14.5, fontWeight: 800, color: T.ink, fontVariantNumeric: "tabular-nums" }}>{money(course.claimedAmount)}</p>
            </div>
            <div>
              <p style={{ margin: 0, fontSize: 11, color: T.inkMuted }}>Paid</p>
              <p style={{ margin: "2px 0 0", fontSize: 14.5, fontWeight: 800, color: "#047857", fontVariantNumeric: "tabular-nums" }}>{money(course.paidAmount)}</p>
            </div>
          </div>
        </div>

        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10, background: "#fff" }}>
          <p style={{ margin: 0, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: T.inkMuted }}>How it's claimed</p>
          <p style={{ margin: 0, fontSize: 13, color: T.ink, lineHeight: 1.5 }}>
            {byModule
              ? <>This course has {units.length} modules. Claim each one when it&apos;s delivered, with an advance ({course.advancePercent}%) while it runs if you need one.</>
              : <>This course has one module, so it&apos;s claimed as a whole: an advance ({course.advancePercent}%) while it runs, then the full payment.</>}
            {" "}{course.supervisor ? <>Your supervisor, <strong>{course.supervisor.name}</strong>, approves it and the admin pays.</> : "It goes to the admin, who approves and pays it."}
          </p>
          {course.readyUnits > 0 && (
            <p style={{ margin: "auto 0 0", display: "flex", gap: 6, fontSize: 12.5, fontWeight: 700, color: "#C2410C" }}><FiInfo size={13} style={{ flexShrink: 0, marginTop: 2 }} /> {byModule ? `${course.readyUnits} ${course.readyUnits === 1 ? "module is" : "modules are"} ready to claim.` : "Ready to claim."}</p>
          )}
        </div>
      </div>

      {/* The modules, each claimed on its own (or the whole course, when it has one module). */}
      <div style={{ ...cardStyle, padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <span style={{ width: 32, height: 32, borderRadius: 9, background: T.tintBg, color: T.accent, display: "grid", placeItems: "center" }}><FiLayers size={16} /></span>
          <div>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>{byModule ? "Modules" : "Claim"}</p>
            <p style={{ margin: "1px 0 0", fontSize: 12, color: T.inkMuted }}>{byModule ? "Pick a module to see its sessions and claims." : "One module, claimed as a whole."}</p>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {units.map((unit) => (
            <UnitRow key={unit.key} unit={unit} money={money} selected={selected?.key === unit.key} onSelect={() => selectUnit(unit.key)} onRequest={() => { selectUnit(unit.key); setRequesting(unit.key); }} />
          ))}
        </div>
      </div>

      {/* What a reviewer will look at before approving — worth getting to 100% before claiming. */}
      <div style={{ ...cardStyle, padding: "16px 20px", display: "flex", gap: 18, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: T.ink }}>Records for delivered sessions{byModule && selectedName ? ` · ${selectedName}` : ""}</p>
          <p style={{ margin: "3px 0 0", fontSize: 12, color: T.inkMuted, lineHeight: 1.5 }}>{course.supervisor ? "Your supervisor sees" : "The admin sees"} these with your claim.</p>
        </div>
        <Evidence label="Attendance marked" done={evidence.attendanceMarked} of={evidence.sessionsDelivered} empty="—" />
        <Evidence label="Assignments graded" done={evidence.assignmentsGraded} of={evidence.assignmentsExpected} empty="None set" />
        <Evidence label="Reports done" done={evidence.reportsDone} of={evidence.reportsExpected} empty="Not needed" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 440px), 1fr))", gap: 16, alignItems: "start" }}>
        <SessionEvidence course={shownCourse} />

        <div style={{ ...cardStyle, padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
            <div>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>Claim history</p>
              <p style={{ margin: "2px 0 0", fontSize: 12, color: T.inkMuted }}>{byModule && selectedName ? `${course.courseName} · ${selectedName}` : course.courseName}</p>
            </div>
            <span style={{ minWidth: 28, height: 28, padding: "0 8px", borderRadius: 999, background: "#F1F5F9", color: T.inkMuted, fontSize: 12, fontWeight: 800, display: "grid", placeItems: "center" }}>{shownClaims.length}</span>
          </div>
          {shownClaims.length === 0 ? (
            <div style={{ padding: "32px 16px", textAlign: "center", borderRadius: 12, border: `1.5px dashed ${T.tintBorder}`, background: "#F8FBFE" }}>
              <FiFileText size={22} color={T.inkFaint} />
              <p style={{ margin: "8px 0 0", fontSize: 14, fontWeight: 700, color: T.ink }}>No claims yet</p>
              <p style={{ margin: "4px 0 0", fontSize: 12.5, color: T.inkMuted }}>Payment requests for this {byModule ? "module" : "course"} will appear here.</p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {shownClaims.map((claim) => (
                <ClaimCard
                  key={claim.id}
                  claim={claim}
                  actions={claim.status === "pending_supervisor" || claim.status === "pending_admin" ? (
                    <button type="button" onClick={() => onWithdraw(claim)} disabled={withdraw.isPending} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #FECACA", background: "#fff", color: "#B91C1C", fontSize: 12, fontWeight: 700, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>Withdraw</button>
                  ) : null}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {requesting && <RequestPaymentModal course={course} unitKey={requesting} onClose={() => setRequesting(null)} />}
    </div>
  );
}
