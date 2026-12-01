import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiAward, FiX, FiChevronRight, FiChevronDown, FiTarget, FiMaximize2, FiCheck, FiPlay, FiClock, FiBookOpen, FiMap } from "react-icons/fi";
import CertificateViewer from "./CertificateViewer";
import { certificateFields, formatCertificateDate, KIND_LABELS } from "../utils/certificate";

/* ──────────────────────────────────────────────────────────────────────────
 * The learner's own "trophy cabinet" on their profile — certificates shown as
 * things earned, not rows in a list.
 *
 *   header      how many they hold, by kind, and the next milestone to reach
 *   latest      the newest certificate, large, with its real sheet as a preview
 *   collection  the rest as a grid of small sheets (the first few, then
 *               "Show all" — it stays tidy whether they hold two or twenty)
 *   next        what they can earn next, each with real progress: sessions
 *               done in a course, courses done in a pathway
 *
 * Clicking any certificate opens it in a preview right here (download and the
 * verification link included) — no leaving the profile.
 *
 * Every number is real: `certificates` are the ones they hold, `progress` comes
 * from the server's own count (certificate.service.js's progressForLearner).
 * ────────────────────────────────────────────────────────────────────────── */

const NAVY = "#25476a";
const NAVY_DEEP = "#1a3550";
const SKY = "#38aae1";
const GOLD = "#feb139";
const GOLD_DEEP = "#B45309";
const INK = "#111827";
const INK_MUTED = "#6B7280";
const INK_FAINT = "#9CA3AF";
const BORDER = "#E5E7EB";

// Milestones on the way up — the next one not yet reached is what the header points at.
const MILESTONES = [
  { at: 1, name: "First certificate" },
  { at: 3, name: "Rising star" },
  { at: 5, name: "High achiever" },
  { at: 10, name: "Trailblazer" },
  { at: 20, name: "Legend" },
];

const KIND_COLOR = { course: SKY, module: "#D97706", pathway: "#7C3AED", bootcamp: "#059669" };
const NEW_FOR_DAYS = 14;
const COLLECTION_PREVIEW = 6;

const isNew = (issuedAt) => issuedAt && Date.now() - new Date(issuedAt).getTime() < NEW_FOR_DAYS * 86400000;

function KindChip({ kind, light = false }) {
  const color = KIND_COLOR[kind] || SKY;
  return (
    <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", borderRadius: 20, padding: "3px 9px", color: light ? "#fff" : color, backgroundColor: light ? "rgba(255,255,255,0.18)" : `${color}1A`, whiteSpace: "nowrap" }}>
      {KIND_LABELS[kind] || "Course"}
    </span>
  );
}

function NewRibbon() {
  return (
    <span style={{ position: "absolute", top: 10, left: -4, zIndex: 2, backgroundColor: GOLD, color: NAVY_DEEP, fontSize: 10, fontWeight: 900, letterSpacing: "0.08em", padding: "4px 10px 4px 12px", borderRadius: "0 20px 20px 0", boxShadow: "0 2px 6px rgba(0,0,0,0.18)" }}>
      NEW
    </span>
  );
}

function ProgressBar({ done, total, color = SKY }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: 8, backgroundColor: "#EEF2F6", overflow: "hidden" }}>
      <div style={{ width: `${percent}%`, height: "100%", borderRadius: 8, backgroundColor: color, transition: "width 400ms ease" }} />
    </div>
  );
}

// A certificate in the collection: its real sheet, small, under its name.
function CertificateTile({ certificate, onOpen }) {
  const c = certificateFields(certificate);
  return (
    <button
      type="button"
      onClick={() => onOpen(certificate)}
      className="ach-tile"
      aria-label={`Open your certificate for ${c.title}`}
      style={{ position: "relative", textAlign: "left", padding: 10, borderRadius: 14, border: `1px solid ${BORDER}`, backgroundColor: "#fff", cursor: "pointer", fontFamily: "Inter, sans-serif", display: "flex", flexDirection: "column", gap: 10 }}
    >
      {isNew(c.issuedAt) && <NewRibbon />}
      <div style={{ pointerEvents: "none" }}>
        <CertificateViewer certificate={certificate} actions={false} />
      </div>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</p>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 5 }}>
          <KindChip kind={c.kind} />
          <span style={{ fontSize: 11.5, color: INK_FAINT }}>{formatCertificateDate(c.issuedAt)}</span>
        </div>
      </div>
    </button>
  );
}

/* ── Up next: the learning journey (1 Dec 2026) ───────────────────────────────
 * What's still to earn, drawn the way the learning is built — a pathway holds
 * courses, a course holds modules — instead of one flat pile of cards:
 *
 *   next step   one sentence: the module (or course) to carry on with
 *   pathway     a labelled frame around its courses, in the pathway's order;
 *               courses already earned or not started are one-line rows
 *   course      a card with one bar split by module, then its modules as
 *               numbered steps in course order, each in one of five states,
 *               and the certificate finishing it earns
 *
 * Wording stays neutral ("Keep going with…") — the same section shows on the
 * learner's own profile, the parent's view and the staff learner page.
 * ────────────────────────────────────────────────────────────────────────── */

const PURPLE = KIND_COLOR.pathway;
const SKY_DEEP = "#0369A1";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// "Module 1:" → "Module 1" — some module names end in punctuation.
const tidy = (name) => (name || "").replace(/[\s:.\-–—·|]+$/, "") || "Untitled";

// earned (certificate held) · waiting (every session done, certificate not given yet) ·
// started · todo · open (nothing marked in it — its certificate comes at its last session).
function stepState(m) {
  if (m.earned) return "earned";
  if (m.total === 0) return "open";
  if (m.done >= m.total) return "waiting";
  return m.done > 0 ? "started" : "todo";
}
const courseState = (c) => (c.done >= c.total ? "waiting" : c.done > 0 ? "started" : "todo");

// The step to carry on with: the first one under way, else the first not started.
function currentStep(course) {
  const steps = course.modules || [];
  return steps.find((m) => stepState(m) === "started") || steps.find((m) => stepState(m) === "todo") || null;
}

// The course the "next step" points at: one under way (furthest first), then one not started,
// then one finished and waiting for its certificate.
function pickFocus(courses) {
  const rank = { started: 0, todo: 1, waiting: 2 };
  return [...courses].sort((a, b) => rank[courseState(a)] - rank[courseState(b)] || b.done / b.total - a.done / a.total)[0] || null;
}

const STEP_LOOK = {
  earned: { bg: "#FEF3E2", color: GOLD_DEEP, line: GOLD },
  waiting: { bg: "#FEF3E2", color: GOLD_DEEP, line: GOLD },
  started: { bg: "#E0F2FE", color: SKY_DEEP, line: BORDER },
  todo: { bg: "#F1F5F9", color: INK_MUTED, line: BORDER },
  open: { bg: "#F1F5F9", color: INK_MUTED, line: BORDER },
};

function Pill({ children, tone = "sky" }) {
  const look = tone === "sky" ? { bg: SKY, color: "#fff" } : tone === "gold" ? { bg: "#FEF3E2", color: GOLD_DEEP } : { bg: "#F1F5F9", color: INK_MUTED };
  return (
    <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.05em", textTransform: "uppercase", borderRadius: 20, padding: "3px 9px", backgroundColor: look.bg, color: look.color, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

// One sentence on top: what to do next.
function NextStepBanner({ course }) {
  const step = currentStep(course);
  const count = (course.modules || []).length;
  let title;
  let detail;
  if (courseState(course) === "waiting") {
    title = `Every session of ${course.title} is done`;
    detail = "The course certificate is given out by the teacher at the course's last session.";
  } else if (step) {
    const started = stepState(step) === "started";
    title = `${started ? "Keep going with" : "Start"} ${tidy(step.title)}`;
    detail = `Module ${step.number} of ${count} in ${course.title} · ${started ? `${plural(step.total - step.done, "session")} to go` : plural(step.total, "session")}`;
  } else {
    const started = courseState(course) === "started";
    title = `${started ? "Keep going with" : "Start"} ${course.title}`;
    detail = `${plural(course.total - course.done, "session")} to go for the course certificate`;
  }
  const waiting = courseState(course) === "waiting";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", borderRadius: 14, background: waiting ? "linear-gradient(135deg, #FFF8EC, #FEF3E2)" : "linear-gradient(135deg, #F0F9FF, #E0F2FE)", border: `1px solid ${waiting ? "#FDE3B5" : "#BAE6FD"}` }}>
      <div style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: waiting ? GOLD : SKY, color: waiting ? NAVY_DEEP : "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        {waiting ? <FiClock size={18} /> : <FiPlay size={18} />}
      </div>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.09em", textTransform: "uppercase", color: waiting ? GOLD_DEEP : SKY_DEEP }}>Next step</p>
        <p style={{ margin: "2px 0 0", fontSize: 15, fontWeight: 800, color: INK, lineHeight: 1.3 }}>{title}</p>
        <p style={{ margin: "3px 0 0", fontSize: 12.5, color: INK_MUTED, lineHeight: 1.45 }}>{detail}</p>
      </div>
    </div>
  );
}

// The course's bar, split into its modules (each as wide as its sessions), so 10 of 37 reads
// as "one module done, the next one started". A course without modules gets one plain bar.
function ModuleBar({ course }) {
  const segments = (course.modules || []).filter((m) => m.total > 0);
  const finished = courseState(course) === "waiting";
  if (segments.length < 2) return <ProgressBar done={course.done} total={course.total} color={finished ? GOLD : SKY} />;
  const percent = course.total ? Math.round((course.done / course.total) * 100) : 0;
  return (
    <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${course.title}: ${course.done} of ${course.total} sessions done`} style={{ display: "flex", gap: 3 }}>
      {segments.map((m) => {
        const state = stepState(m);
        const fill = state === "earned" ? 100 : Math.round((m.done / m.total) * 100);
        return (
          <div key={m.id} title={`${tidy(m.title)}: ${m.done} of ${m.total}`} style={{ flex: m.total, height: 10, borderRadius: 6, backgroundColor: "#EEF2F6", overflow: "hidden" }}>
            <div style={{ width: `${fill}%`, height: "100%", backgroundColor: state === "earned" || state === "waiting" ? GOLD : SKY, transition: "width 400ms ease" }} />
          </div>
        );
      })}
    </div>
  );
}

// A module as a numbered step: where it stands, and what it's waiting for.
function ModuleStep({ step, count, isCurrent, last, onOpenCertificate }) {
  const state = stepState(step);
  const look = STEP_LOOK[state];
  const icon = state === "earned" ? <FiAward size={14} /> : state === "waiting" ? <FiCheck size={15} /> : state === "started" ? <FiPlay size={13} /> : <span style={{ fontSize: 12.5, fontWeight: 800 }}>{step.number}</span>;
  const left = step.total - step.done;
  return (
    <li className={`un-step${isCurrent ? " un-step-current" : ""}`}>
      <div className="un-rail" aria-hidden="true">
        <span style={{ width: 30, height: 30, borderRadius: "50%", backgroundColor: look.bg, color: look.color, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: isCurrent ? `0 0 0 3px #fff, 0 0 0 5px ${SKY}` : "none", flexShrink: 0 }}>
          {icon}
        </span>
        {!last && <span style={{ flex: 1, width: 2, minHeight: 12, backgroundColor: look.line, marginTop: 4 }} />}
      </div>
      <div style={{ minWidth: 0, flex: 1, paddingBottom: last ? 0 : 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: INK_FAINT }}>Module {step.number} of {count}</span>
          {isCurrent && <Pill>{state === "started" ? "You are here" : "Start here"}</Pill>}
        </div>
        <p style={{ margin: "2px 0 0", fontSize: 14, fontWeight: 700, color: state === "todo" || state === "open" ? "#374151" : INK, lineHeight: 1.35 }}>{tidy(step.title)}</p>
        {state === "earned" && (
          <p style={{ margin: "3px 0 0", fontSize: 12, color: GOLD_DEEP, fontWeight: 600 }}>
            Certificate earned
            {step.certificateId && onOpenCertificate && (
              <> · <button type="button" onClick={() => onOpenCertificate(step.certificateId)} className="un-link">View it</button></>
            )}
          </p>
        )}
        {state === "waiting" && (
          <p style={{ margin: "3px 0 0", fontSize: 12, color: INK_MUTED, lineHeight: 1.45 }}>
            <strong style={{ color: GOLD_DEEP }}>All {plural(step.total, "session")} done · certificate on its way.</strong> The teacher gives it out at the end of the module.
          </p>
        )}
        {state === "started" && (
          <>
            <div style={{ margin: "7px 0 5px", maxWidth: 280 }}><ProgressBar done={step.done} total={step.total} /></div>
            <p style={{ margin: 0, fontSize: 12, color: INK_MUTED }}>{step.done} of {plural(step.total, "session")} done · {left === 1 ? "just 1 to go" : `${left} to go`}</p>
          </>
        )}
        {state === "todo" && <p style={{ margin: "3px 0 0", fontSize: 12, color: INK_FAINT }}>{plural(step.total, "session")} · not started yet</p>}
        {state === "open" && <p style={{ margin: "3px 0 0", fontSize: 12, color: INK_FAINT }}>No marked work in this module · its certificate comes at its last session</p>}
      </div>
    </li>
  );
}

// What finishing something earns — said under the thing itself.
function Reward({ children }) {
  return (
    <p style={{ margin: 0, display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: INK_MUTED, lineHeight: 1.45 }}>
      <FiAward size={15} color={GOLD_DEEP} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{children}</span>
    </p>
  );
}

function courseSummary(course) {
  const state = courseState(course);
  if (state === "waiting") return `All ${plural(course.total, "session")} done · certificate on its way`;
  if (state === "todo") return `Not started yet · ${plural(course.total, "session")}`;
  return `${course.done} of ${plural(course.total, "session")} done · ${course.total - course.done} to go`;
}

// A course under way: its bar, its modules as steps (folded unless it's the one in focus).
function CourseCard({ course, open, onToggle, isFocus, onOpenCertificate }) {
  const steps = course.modules || [];
  const current = currentStep(course);
  const waiting = courseState(course) === "waiting";
  const toggles = steps.length > 0;
  return (
    <div className="un-course" style={{ borderRadius: 14, border: `1px solid ${isFocus ? "#BAE6FD" : BORDER}`, backgroundColor: "#fff", boxShadow: isFocus ? "0 4px 14px rgba(56,170,225,0.12)" : "none" }}>
      <div className="un-course-head">
        <div style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: waiting ? "#FEF3E2" : "#E0F2FE", color: waiting ? GOLD_DEEP : SKY_DEEP, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <FiBookOpen size={17} />
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <KindChip kind="course" />
            {steps.length > 0 && <span style={{ fontSize: 11.5, color: INK_FAINT }}>{plural(steps.length, "module")}</span>}
          </div>
          <p style={{ margin: "4px 0 0", fontSize: 15.5, fontWeight: 800, color: INK, lineHeight: 1.3 }}>{course.title}</p>
          <div style={{ margin: "10px 0 6px" }}><ModuleBar course={course} /></div>
          <p style={{ margin: 0, fontSize: 12, color: waiting ? GOLD_DEEP : INK_MUTED, fontWeight: waiting ? 600 : 400 }}>{courseSummary(course)}</p>
        </div>
        {toggles && (
          <button type="button" onClick={onToggle} aria-expanded={open} aria-label={open ? `Hide the modules of ${course.title}` : `Show the modules of ${course.title}`} className="un-toggle">
            <FiChevronDown size={18} style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 160ms ease" }} />
          </button>
        )}
      </div>

      {toggles && open && (
        <ol className="un-steps">
          {steps.map((m, i) => (
            <ModuleStep key={m.id} step={m} count={steps.length} isCurrent={current?.id === m.id} last={i === steps.length - 1} onOpenCertificate={onOpenCertificate} />
          ))}
        </ol>
      )}
      {toggles && !open && current && (
        <button type="button" onClick={onToggle} className="un-peek">
          {stepState(current) === "started" ? "You are on" : "Next:"} <strong>Module {current.number} · {tidy(current.title)}</strong>
        </button>
      )}

      <div className="un-course-foot">
        <Reward>
          {steps.length > 1
            ? <>Finish all {steps.length} modules to earn the <strong style={{ color: INK }}>{course.title}</strong> course certificate. Each module has a certificate of its own on the way.</>
            : <>Finish every session to earn the <strong style={{ color: INK }}>{course.title}</strong> course certificate.</>}
        </Reward>
      </div>
    </div>
  );
}

// A pathway course that isn't drawn as a card: earned, not started, or drawn in another pathway.
function CourseRow({ course, under, onOpenCertificate }) {
  const earned = course.earned;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 12, border: `1px ${earned ? "solid #FDE3B5" : `dashed ${BORDER}`}`, backgroundColor: earned ? "#FFFBF3" : "#fff" }}>
      <span style={{ width: 30, height: 30, borderRadius: "50%", backgroundColor: earned ? "#FEF3E2" : "#F1F5F9", color: earned ? GOLD_DEEP : INK_FAINT, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        {earned ? <FiAward size={14} /> : <FiBookOpen size={14} />}
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: earned ? INK : "#374151", lineHeight: 1.35 }}>{course.title}</p>
        <p style={{ margin: "2px 0 0", fontSize: 12, color: earned ? GOLD_DEEP : INK_FAINT, fontWeight: earned ? 600 : 400 }}>
          {earned ? "Course certificate earned" : under ? courseSummary(under) : course.startedElsewhere ? "Under way in another class" : "Not started yet"}
          {earned && course.certificateId && onOpenCertificate && (
            <> · <button type="button" onClick={() => onOpenCertificate(course.certificateId)} className="un-link">View it</button></>
          )}
        </p>
      </div>
    </div>
  );
}

// A pathway: a labelled frame around its courses, in the pathway's order.
function PathwayFrame({ pathway, renderCourse, onOpenCertificate }) {
  const left = pathway.total - pathway.done;
  return (
    <div style={{ borderRadius: 16, border: `1.5px solid ${PURPLE}33`, backgroundColor: "#FBF9FF", overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "14px 16px 12px", flexWrap: "wrap" }}>
        <div style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: `${PURPLE}1A`, color: PURPLE, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <FiMap size={17} />
        </div>
        <div style={{ minWidth: 0, flex: "1 1 220px" }}>
          <KindChip kind="pathway" />
          <p style={{ margin: "4px 0 0", fontSize: 15.5, fontWeight: 800, color: INK, lineHeight: 1.3 }}>{pathway.title}</p>
        </div>
        <div className="un-path-progress">
          <p>{pathway.done} of {plural(pathway.total, "course")} done</p>
          <ProgressBar done={pathway.done} total={pathway.total} color={PURPLE} />
        </div>
      </div>
      <div className="un-path-body">
        {pathway.items.map((item) => item.type === "card"
          ? <div key={item.course.id}>{renderCourse(item.course)}</div>
          : <CourseRow key={item.course.id} course={item.course} under={item.under} onOpenCertificate={onOpenCertificate} />)}
      </div>
      <div style={{ padding: "11px 16px", borderTop: `1px solid ${PURPLE}22`, backgroundColor: `${PURPLE}0A` }}>
        <Reward>
          {left === 0
            ? <>Every course is done. The <strong style={{ color: INK }}>{pathway.title}</strong> pathway certificate is on its way.</>
            : <>Finish {pathway.total === 1 ? "this course" : `all ${pathway.total} courses`} to earn the <strong style={{ color: INK }}>{pathway.title}</strong> pathway certificate{left < pathway.total ? ` (${left} to go)` : ""}.</>}
        </Reward>
      </div>
    </div>
  );
}

// The certificate, large, over the page — with Download PDF and the verification link.
function PreviewDialog({ certificate, onClose }) {
  const c = certificateFields(certificate);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Certificate for ${c.title}`}
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 1300, backgroundColor: "rgba(17,24,39,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, overflowY: "auto" }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 980, maxHeight: "100%", overflowY: "auto", backgroundColor: "#fff", borderRadius: 18, padding: "18px 20px 22px", fontFamily: "Inter, sans-serif" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: INK }}>{c.title}</h2>
              <KindChip kind={c.kind} />
            </div>
            <p style={{ margin: "4px 0 0", fontSize: 12.5, color: INK_MUTED }}>
              Awarded {formatCertificateDate(c.issuedAt)} · {c.number}
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            {certificate.id && (
              <Link to={`/learner-portal/certificates/${certificate.id}`} aria-label="Open on its own page" title="Open on its own page" style={{ width: 34, height: 34, borderRadius: 9, border: `1.5px solid ${BORDER}`, color: NAVY, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <FiMaximize2 size={15} />
              </Link>
            )}
            <button type="button" onClick={onClose} aria-label="Close" style={{ width: 34, height: 34, borderRadius: 9, border: `1.5px solid ${BORDER}`, background: "#fff", color: INK_MUTED, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <FiX size={17} />
            </button>
          </div>
        </div>
        <CertificateViewer certificate={certificate} />
      </div>
    </div>
  );
}

const CSS = `
  .ach-tile { transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease; }
  .ach-tile:hover, .ach-tile:focus-visible { transform: translateY(-3px); box-shadow: 0 10px 24px rgba(37,71,106,0.14); border-color: #a8d5ee; }
  .ach-feature-btn { transition: transform 160ms ease, box-shadow 160ms ease; }
  .ach-feature-btn:hover { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(0,0,0,0.2); }
  .ach-latest { display: grid; gap: 20px; grid-template-columns: minmax(0, 1fr); align-items: center; }
  @media (min-width: 820px) { .ach-latest { grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); } }
  @media (prefers-reduced-motion: reduce) { .ach-tile, .ach-feature-btn { transition: none; } .ach-tile:hover, .ach-feature-btn:hover { transform: none; } }

  .un-course-head { display: flex; align-items: flex-start; gap: 12px; padding: 16px 18px 14px; }
  .un-course-foot { padding: 11px 18px; border-top: 1px solid #EEF2F6; background: #FAFBFC; border-radius: 0 0 14px 14px; }
  .un-steps { list-style: none; margin: 0; padding: 4px 18px 16px 18px; }
  .un-step { display: flex; gap: 12px; }
  .un-rail { display: flex; flex-direction: column; align-items: center; width: 30px; flex-shrink: 0; }
  .un-step-current > div:last-child { background: #F0F9FF; border-radius: 10px; padding: 8px 10px 10px; margin: -4px 0 10px; }
  .un-toggle { width: 34px; height: 34px; border-radius: 9px; border: 1.5px solid ${BORDER}; background: #fff; color: ${INK_MUTED}; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .un-toggle:hover, .un-toggle:focus-visible { border-color: #a8d5ee; color: ${NAVY}; }
  .un-peek { display: block; width: calc(100% - 36px); margin: 0 18px 14px; text-align: left; padding: 8px 12px; border-radius: 10px; border: none; background: #F0F9FF; color: ${INK_MUTED}; font-size: 12.5px; font-family: Inter, sans-serif; cursor: pointer; }
  .un-peek strong { color: ${SKY_DEEP}; }
  .un-link { background: none; border: none; padding: 0; color: ${NAVY}; font: inherit; font-weight: 700; text-decoration: underline; cursor: pointer; }
  .un-path-progress { flex: 0 1 220px; min-width: 160px; }
  .un-path-progress p { margin: 0 0 6px; font-size: 12px; color: ${INK_MUTED}; text-align: right; }
  .un-path-body { padding: 0 12px 12px; display: flex; flex-direction: column; gap: 10px; }
  .un-grid { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
  @media (min-width: 1100px) { .un-grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; } }
  @media (max-width: 520px) {
    .un-course-head { padding: 14px 14px 12px; }
    .un-steps { padding: 4px 14px 14px; }
    .un-course-foot { padding: 10px 14px; }
    .un-peek { width: calc(100% - 28px); margin: 0 14px 12px; }
    .un-path-progress { flex: 1 1 100%; }
    .un-path-progress p { text-align: left; }
    .un-path-body { padding: 0 8px 8px; }
  }
`;

export default function AchievementsShowcase({ certificates = [], progress, isLoading = false }) {
  const [open, setOpen] = useState(null);
  const [showAll, setShowAll] = useState(false);
  // Which course cards show their modules: the one in focus unless folded; others when opened.
  const [openCourses, setOpenCourses] = useState({});

  // Newest first — the list arrives that way, but the showcase depends on it.
  const earned = useMemo(
    () => [...certificates].filter((c) => (c.status || "issued") === "issued").sort((a, b) => new Date(b.issuedAt) - new Date(a.issuedAt)),
    [certificates]
  );
  const [latest, ...rest] = earned;
  const counts = useMemo(() => earned.reduce((acc, c) => ({ ...acc, [c.kind || "course"]: (acc[c.kind || "course"] || 0) + 1 }), {}), [earned]);
  const reached = [...MILESTONES].reverse().find((m) => earned.length >= m.at) || null;
  const nextMilestone = MILESTONES.find((m) => earned.length < m.at) || null;

  // The journey: each pathway with its courses in order (a course under way drawn as a card once,
  // in the first pathway that has it), the courses in no pathway, and the course in focus.
  const journey = useMemo(() => {
    const courses = progress?.courses || [];
    const byId = new Map(courses.map((c) => [c.id, c]));
    const drawn = new Set();
    const pathways = (progress?.pathways || []).map((p) => ({
      ...p,
      items: (p.courses || []).map((pc) => {
        const under = byId.get(pc.id);
        if (under && !drawn.has(under.id)) { drawn.add(under.id); return { type: "card", course: under }; }
        return { type: "row", course: pc, under: under || null };
      }),
    }));
    const focus = pickFocus(courses);
    // In no pathway: the one in focus first, then as the server sorted them (closest to done).
    const loose = courses.filter((c) => !drawn.has(c.id)).sort((a, b) => (b.id === focus?.id) - (a.id === focus?.id));
    return { pathways, loose, focus, any: courses.length > 0 || pathways.length > 0 };
  }, [progress]);
  const certificateById = useMemo(() => new Map(earned.filter((c) => c.id).map((c) => [c.id, c])), [earned]);
  const openCertificate = (id) => { const c = certificateById.get(id); if (c) setOpen(c); };
  const isOpen = (course) => openCourses[course.id] ?? course.id === journey.focus?.id;
  const renderCourse = (course) => (
    <CourseCard
      course={course}
      open={isOpen(course)}
      isFocus={course.id === journey.focus?.id}
      onToggle={() => setOpenCourses((s) => ({ ...s, [course.id]: !isOpen(course) }))}
      onOpenCertificate={openCertificate}
    />
  );
  const collection = showAll ? rest : rest.slice(0, COLLECTION_PREVIEW);

  return (
    <section style={{ borderRadius: 18, overflow: "hidden", border: `1px solid ${BORDER}`, backgroundColor: "#fff", boxShadow: "0 1px 4px rgba(0,0,0,0.06)", fontFamily: "Inter, sans-serif" }}>
      <style>{CSS}</style>

      {/* header — the tally and the next milestone */}
      <div style={{ position: "relative", overflow: "hidden", padding: "22px 24px", color: "#fff", background: `linear-gradient(135deg, ${NAVY_DEEP} 0%, ${NAVY} 45%, #2e7db5 100%)` }}>
        <div style={{ position: "absolute", top: -50, right: -30, width: 190, height: 190, borderRadius: "50%", backgroundColor: "rgba(254,177,57,0.14)", pointerEvents: "none" }} />
        <div style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 18, justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ width: 54, height: 54, borderRadius: 16, backgroundColor: GOLD, color: NAVY_DEEP, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 6px 16px rgba(254,177,57,0.4)", flexShrink: 0 }}>
              <FiAward size={27} />
            </div>
            <div>
              <p style={{ margin: 0, fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(255,255,255,0.72)" }}>My achievements</p>
              <h2 style={{ margin: "3px 0 0", fontSize: 22, fontWeight: 900, lineHeight: 1.15 }}>
                {earned.length === 0 ? "Your first certificate is waiting" : `${earned.length} certificate${earned.length === 1 ? "" : "s"} earned`}
              </h2>
              {reached && <p style={{ margin: "4px 0 0", fontSize: 13, fontWeight: 700, color: GOLD }}>★ {reached.name}</p>}
            </div>
          </div>

          {earned.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {Object.keys(KIND_LABELS).filter((k) => counts[k]).map((k) => (
                <div key={k} style={{ padding: "8px 14px", borderRadius: 12, backgroundColor: "rgba(255,255,255,0.12)", textAlign: "center", minWidth: 74 }}>
                  <p style={{ margin: 0, fontSize: 20, fontWeight: 900, lineHeight: 1 }}>{counts[k]}</p>
                  <p style={{ margin: "4px 0 0", fontSize: 11, color: "rgba(255,255,255,0.78)" }}>{KIND_LABELS[k]}{counts[k] === 1 ? "" : "s"}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {nextMilestone && (
          <div style={{ position: "relative", marginTop: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12, marginBottom: 6, color: "rgba(255,255,255,0.85)" }}>
              <span>Next milestone: <strong style={{ color: "#fff" }}>{nextMilestone.name}</strong></span>
              <span style={{ whiteSpace: "nowrap" }}>{earned.length} / {nextMilestone.at}</span>
            </div>
            <div role="progressbar" aria-valuenow={earned.length} aria-valuemin={0} aria-valuemax={nextMilestone.at} style={{ height: 8, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.18)", overflow: "hidden" }}>
              <div style={{ width: `${(earned.length / nextMilestone.at) * 100}%`, height: "100%", borderRadius: 8, backgroundColor: GOLD, transition: "width 400ms ease" }} />
            </div>
          </div>
        )}
      </div>

      <div style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 26 }}>
        {isLoading && <p style={{ margin: 0, fontSize: 13, color: INK_FAINT }}>Loading…</p>}

        {/* latest — the newest one, large */}
        {latest && (() => {
          const c = certificateFields(latest);
          return (
            <div className="ach-latest">
              <button type="button" onClick={() => setOpen(latest)} className="ach-tile" aria-label={`Open your certificate for ${c.title}`} style={{ position: "relative", padding: 0, border: `1px solid ${BORDER}`, borderRadius: 12, background: "none", cursor: "pointer" }}>
                {isNew(c.issuedAt) && <NewRibbon />}
                <div style={{ pointerEvents: "none" }}>
                  <CertificateViewer certificate={latest} actions={false} />
                </div>
              </button>
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: "0.09em", textTransform: "uppercase", color: GOLD_DEEP }}>
                  {rest.length === 0 ? "Your certificate" : "Latest certificate"}
                </p>
                <h3 style={{ margin: "6px 0 8px", fontSize: 21, fontWeight: 800, color: INK, lineHeight: 1.2 }}>{c.title}</h3>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <KindChip kind={c.kind} />
                  <span style={{ fontSize: 12.5, color: INK_MUTED }}>Awarded {formatCertificateDate(c.issuedAt)}{c.hubName ? ` · ${c.hubName}` : ""}</span>
                </div>
                <p style={{ margin: "12px 0 16px", fontSize: 13.5, color: INK_MUTED, lineHeight: 1.55 }}>
                  You completed {c.kindNoun}. Open it to see it full size, download it, or share the link that proves it is genuine.
                </p>
                <button type="button" onClick={() => setOpen(latest)} className="ach-feature-btn" style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 18px", borderRadius: 10, border: "none", backgroundColor: GOLD, color: NAVY_DEEP, fontSize: 13.5, fontWeight: 800, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
                  View my certificate <FiChevronRight size={16} />
                </button>
              </div>
            </div>
          );
        })()}

        {/* collection — the rest */}
        {rest.length > 0 && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: INK }}>My collection <span style={{ color: INK_FAINT, fontWeight: 700 }}>· {rest.length} more</span></h3>
              {rest.length > COLLECTION_PREVIEW && (
                <button type="button" onClick={() => setShowAll((v) => !v)} style={{ background: "none", border: "none", color: NAVY, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "Inter, sans-serif" }}>
                  {showAll ? "Show fewer" : `Show all ${rest.length}`}
                </button>
              )}
            </div>
            <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 210px), 1fr))" }}>
              {collection.map((certificate) => <CertificateTile key={certificate.id || certificate.certificateNumber} certificate={certificate} onOpen={setOpen} />)}
            </div>
          </div>
        )}

        {/* next — the journey: next step, then pathway → course → module steps */}
        {journey.any && (
          <div>
            <h3 style={{ margin: "0 0 12px", fontSize: 14, fontWeight: 800, color: INK, display: "inline-flex", alignItems: "center", gap: 7 }}>
              <FiTarget size={15} color={SKY} /> {earned.length === 0 ? "Earn your first" : "Up next"}
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {journey.focus && <NextStepBanner course={journey.focus} />}
              {journey.pathways.map((p) => (
                <PathwayFrame key={p.id} pathway={p} renderCourse={renderCourse} onOpenCertificate={openCertificate} />
              ))}
              {journey.loose.length > 0 && (
                <div>
                  {journey.pathways.length > 0 && (
                    <p style={{ margin: "2px 0 10px", fontSize: 11, fontWeight: 800, letterSpacing: "0.09em", textTransform: "uppercase", color: INK_FAINT }}>Other courses</p>
                  )}
                  <div className={`un-grid${journey.loose.length > 1 ? " un-grid-2" : ""}`}>
                    {journey.loose.map((c) => <div key={c.id}>{renderCourse(c)}</div>)}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {!isLoading && earned.length === 0 && !journey.any && (
          <p style={{ margin: 0, fontSize: 13.5, color: INK_MUTED, lineHeight: 1.55 }}>
            You earn a certificate for every course you complete, and another for finishing a whole pathway or bootcamp. They will appear here.
          </p>
        )}
      </div>

      {open && <PreviewDialog certificate={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
