import { useMemo } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { FiAlertCircle, FiAward, FiBookOpen, FiCheckCircle, FiClipboard, FiClock, FiPieChart, FiTrendingUp, FiUser, FiUserCheck } from "react-icons/fi";
import { useLearnerCourses } from "../hooks/useLearnerCourses";
import { useAgeCategories, useLearnerBandProgress } from "../../curriculum/hooks/useCompetencies";
import { useIssuedForLearner } from "../../assessments/hooks/useAssessmentSubmission";
import { useAttendanceHistoryQuery } from "../../attendance/hooks/useAttendance";
import { summarizeCoursesProgress, resolveCourseEntryPath } from "../utils/progressStorage";
import { deriveBandJourney } from "../utils/bandJourney";
import Avatar from "../../../components/ui/Avatar";
import SideRail from "../components/SideRail";
import DevelopmentalSnapshotCard from "../components/DevelopmentalSnapshotCard";
import ProgressArcCard from "../components/ProgressArcCard";
import { NextOnlineClassCard } from "../../timetable/components/OnlineClass";
import PositionSummaryCard from "../../rankings/components/PositionSummaryCard";

const T = {
  accent: "#25476a",
  accentDeep: "#1a3550",
  accentMid: "#2e7db5",
  accentLight: "#38aae1",
  tintBg: "#e8f5fb",
  tintBorder: "#a8d5ee",
  ink: "#111827",
  inkMuted: "#6B7280",
  inkFaint: "#9CA3AF",
  border: "#E5E7EB",
};

function cardStyle(extra = {}) {
  return { backgroundColor: "#fff", borderRadius: 16, boxShadow: "0 1px 4px rgba(0,0,0,0.06)", border: `1px solid ${T.border}`, ...extra };
}

function sectionHeaderStyle() {
  return { margin: 0, fontSize: 11, fontWeight: 700, color: T.accentLight, textTransform: "uppercase", letterSpacing: "0.07em" };
}

function HeroPill({ icon, value, label, highlight }) {
  return (
    <div
      style={{
        display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", borderRadius: 14,
        backgroundColor: highlight ? "rgba(254,177,57,0.18)" : "rgba(255,255,255,0.12)",
        border: `1px solid ${highlight ? "rgba(254,177,57,0.4)" : "rgba(255,255,255,0.22)"}`,
        backdropFilter: "blur(6px)",
      }}
    >
      <span style={{ color: highlight ? "#feb139" : "rgba(255,255,255,0.85)", display: "flex" }}>{icon}</span>
      <div>
        <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#fff", lineHeight: 1.1 }}>{value}</p>
        <p style={{ margin: 0, fontSize: 11, color: "rgba(255,255,255,0.75)" }}>{label}</p>
      </div>
    </div>
  );
}

const NAV_TILES = [
  { label: "My Courses",  desc: "Browse your course list", icon: <FiBookOpen />,  path: "/learner-portal/courses" },
  { label: "Assessments", desc: "See what's due",          icon: <FiClipboard />, path: "/learner-portal/assessments" },
  { label: "How I'm doing", desc: "Your work, attendance and skills", icon: <FiPieChart />, path: "/learner-portal/analytics" },
  { label: "Profile",     desc: "Your full record",        icon: <FiUser />,       path: "/learner-portal/profile" },
];

function formatDueDate(dateStr) {
  if (!dateStr) return null;
  const due = new Date(dateStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((due.setHours(0, 0, 0, 0) - today) / 86400000);
  const label = due.toLocaleDateString("en-KE", { day: "numeric", month: "short" });
  if (diffDays < 0) return { label: `Overdue · ${label}`, overdue: true };
  if (diffDays === 0) return { label: `Due today`, overdue: false };
  if (diffDays === 1) return { label: `Due tomorrow`, overdue: false };
  return { label: `Due ${label}`, overdue: false };
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user, learner, learnerLoading, hubs, hubsLoading, cls, selectedHub, mentors, mentorsLoading, activeHomeEnrollment } = useOutletContext();
  const school = selectedHub || null;

  const curriculumId = cls?.curriculumId || activeHomeEnrollment?.curriculumId;
  const { data: courses = [] } = useLearnerCourses(curriculumId, cls?.gradeId, learner?.id);
  // A learner's own dedicated login has no email — fall back to username so progress storage
  // (keyed locally per-learner, see progressStorage.js) doesn't collapse into a shared bucket.
  const progressKey = user?.email || user?.username;
  const progressSummary = useMemo(() => summarizeCoursesProgress(progressKey, courses), [progressKey, courses]);

  // Same stage lookup ProfilePage.jsx uses for ProfileIdentityCard's "Developmental stage"
  // pill — kept in sync here so the dashboard's snapshot card shows the same placement. Stage
  // is hub-specific (see selectedHub.currentStageId's comment in learner.service.js), not a
  // flat learner field, since a learner running two curricula at two hubs has a different one
  // at each.
  const { data: ageCategories = [] } = useAgeCategories(cls?.curriculumId);
  const stage = ageCategories.find((s) => s.id === selectedHub?.currentStageId) || null;

  // "Current Level Summary" for the Developmental Snapshot card — same Engine 4 per-band
  // completion data (indicator-achievement-weighted) and deriveBandJourney logic the Progress
  // Arc card and ProfileIdentityCard both use, so all three surfaces can never disagree about
  // which band this learner is currently at.
  const { data: bandProgress = [] } = useLearnerBandProgress(cls?.curriculumId, learner?.id, selectedHub?.id);
  const { current: currentBand, next: nextBand } = useMemo(() => deriveBandJourney(bandProgress), [bandProgress]);

  const { data: issuedData, isLoading: assessmentsLoading } = useIssuedForLearner();
  // Scoped to the currently-selected hub's class — a learner enrolled at several hubs can have
  // assessments issued in more than one, and mixing them here would misrepresent both.
  const issuedRows = useMemo(
    () => (issuedData?.data || []).filter((r) => !cls?.id || r.issue.classId === cls.id),
    [issuedData, cls?.id]
  );

  const pendingRows = useMemo(
    () => issuedRows
      .filter((r) => r.submission.status === "not_started" || r.submission.status === "in_progress")
      .sort((a, b) => (a.issue.dueDate || "9999").localeCompare(b.issue.dueDate || "9999")),
    [issuedRows]
  );
  const recentlyGraded = useMemo(
    () => issuedRows
      // A survey submission's status is always "graded" too (see grading.utils.js's
      // requiresManualGrading — it releases instantly, never sits for a teacher's review), but
      // it never actually carries a score, so it doesn't belong in a "Recently Graded" list.
      .filter((r) => r.submission.status === "graded" && r.assessment.type !== "survey")
      .sort((a, b) => (b.submission.updatedAt || "").localeCompare(a.submission.updatedAt || ""))
      .slice(0, 3),
    [issuedRows]
  );

  const continueCourse = useMemo(
    () => progressSummary.courses.find((c) => c.percent > 0 && c.percent < 100) || progressSummary.courses[0] || null,
    [progressSummary.courses]
  );

  // Trailing 30-day window, same convention as report.service.js's getHubAnalytics.
  const dateFrom = useMemo(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10), []);
  const dateTo = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const { data: attendanceHistory } = useAttendanceHistoryQuery(cls?.id, dateFrom, dateTo);
  const attendanceRecords = attendanceHistory?.data || [];
  const attendanceRate = attendanceRecords.length
    ? Math.round((attendanceRecords.filter((a) => a.status === "present").length / attendanceRecords.length) * 100)
    : null;

  return (
    <div style={{ fontFamily: "Inter, sans-serif" }}>
      <div style={{ background: `linear-gradient(135deg, ${T.accentDeep} 0%, ${T.accent} 40%, ${T.accentMid} 75%, ${T.accentLight} 100%)`, borderRadius: 20, padding: "28px 32px", marginBottom: 20, position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", top: -40, right: -40, width: 180, height: 180, borderRadius: "50%", backgroundColor: "rgba(255,255,255,0.05)", pointerEvents: "none" }} />
        <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {learner && <Avatar firstName={learner.firstName} lastName={learner.lastName} photo={learner.photo} size={64} borderColor="rgba(255,255,255,0.3)" />}
            <div>
              <h1 style={{ margin: "0 0 6px 0", fontSize: 24, fontWeight: 900, color: "#fff", letterSpacing: "-0.4px", lineHeight: 1.2 }}>
                Welcome back{learner?.firstName ? `, ${learner.firstName}` : ""}
              </h1>
              <p style={{ margin: 0, fontSize: 13, color: "rgba(255,255,255,0.72)", maxWidth: 560 }}>
                {cls ? `${cls.gradeName} · ${school?.name || "…"}` : "Here's an overview of your learning."}
              </p>
            </div>
          </div>

          {learner && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              <HeroPill icon={<FiTrendingUp size={18} />} value={`${progressSummary.percent}%`} label="Course completion" />
              <HeroPill icon={<FiCheckCircle size={18} />} value={progressSummary.completed} label="Courses completed" />
              <HeroPill icon={<FiClipboard size={18} />} value={pendingRows.length} label="Assessments pending" highlight={pendingRows.length > 0} />
              {/* Same "Developmental stage" placement ProfileIdentityCard's first StatusPill
                  shows on the full profile — borrowed here so it's visible without leaving the
                  dashboard. */}
              <HeroPill icon={<FiAward size={18} />} value={stage?.name || "Not placed"} label="Developmental stage" />
              <HeroPill icon={<FiUserCheck size={18} />} value={attendanceRate != null ? `${attendanceRate}%` : "—"} label="Attendance (30d)" />
            </div>
          )}
        </div>
      </div>

      {learnerLoading ? (
        <div style={{ padding: "60px 20px", textAlign: "center", color: T.inkFaint, fontSize: 14 }}>Loading…</div>
      ) : !learner ? (
        <div style={{ textAlign: "center", padding: "60px 24px", backgroundColor: "#fff", borderRadius: 16, border: `1.5px solid ${T.border}` }}>
          <div style={{ width: 64, height: 64, borderRadius: 18, background: "linear-gradient(135deg, #e8f5fb, #d6edf8)", border: "2px solid #a8d5ee", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, margin: "0 auto 16px", color: T.accent }}><FiUserCheck /></div>
          <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 700, color: T.ink }}>No learner profile linked yet</h3>
          <p style={{ margin: 0, fontSize: 13, color: T.inkMuted, lineHeight: 1.6, maxWidth: 440, marginLeft: "auto", marginRight: "auto" }}>
            {user?.email
              ? <>Your account ({user.email}) isn't linked to a learner profile yet. Ask your school to record this same email address as the guardian email on your learner record.</>
              : <>Your account ({user?.username}) isn't linked to a learner profile yet. Ask your guardian or school to check your learner record's username.</>}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <NextOnlineClassCard who="learner" resolveCourseName={(id) => courses.find((c) => c.id === id)?.name} />

          {/* Progress Arc — the gamified progress ladder, given the most prominent spot on the
              page (full width, right under the hero) since motivating the learner to keep moving
              up it is the whole point of showing it here rather than only buried in Profile. */}
          {cls?.curriculumId && <ProgressArcCard curriculumId={cls.curriculumId} learnerId={learner.id} hubId={selectedHub?.id} />}

          {/* My class position — the key things only (modules/rankings); nothing when there's no class or rankings are off. */}
          <PositionSummaryCard classId={cls?.id || null} />

          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
          {/* Main column */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 2, minWidth: 340 }}>
            {/* Continue Learning — the primary call to action, given more visual weight */}
            <div
              onClick={() => continueCourse && navigate(resolveCourseEntryPath("learner", continueCourse.id, progressKey))}
              style={{ ...cardStyle(), overflow: "hidden", display: "flex", cursor: continueCourse ? "pointer" : "default", minHeight: 140 }}
            >
              {!continueCourse ? (
                <div style={{ padding: 24 }}>
                  <h2 style={{ ...sectionHeaderStyle(), marginBottom: 10 }}>Continue Learning</h2>
                  <p style={{ margin: 0, fontSize: 13, color: T.inkFaint }}>Your teacher will add courses once your class is assigned a curriculum.</p>
                </div>
              ) : (
                <>
                  <div style={{ width: 160, flexShrink: 0, backgroundColor: T.tintBg, backgroundImage: continueCourse.coverImage ? `url(${continueCourse.coverImage})` : undefined, backgroundSize: "cover", backgroundPosition: "center" }} />
                  <div style={{ padding: 22, flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 10 }}>
                    <h2 style={sectionHeaderStyle()}>Continue Learning</h2>
                    <p style={{ margin: 0, fontSize: 18, fontWeight: 800, color: T.ink }}>{continueCourse.name}</p>
                    <div style={{ height: 8, borderRadius: 5, backgroundColor: "#F3F4F6", overflow: "hidden", maxWidth: 420 }}>
                      <div style={{ width: `${continueCourse.percent}%`, height: "100%", backgroundColor: T.accentMid }} />
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ fontSize: 12.5, color: T.inkMuted }}>{continueCourse.percent}% complete</span>
                      <span style={{ padding: "5px 14px", borderRadius: 999, backgroundColor: T.accent, color: "#fff", fontSize: 12, fontWeight: 700 }}>
                        {continueCourse.percent > 0 ? "Resume" : "Start"}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Needs Your Attention */}
            <div style={{ ...cardStyle(), padding: 20 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                <h2 style={sectionHeaderStyle()}>Needs Your Attention</h2>
                {pendingRows.length > 0 && (
                  <button type="button" onClick={() => navigate("/learner-portal/assessments")} style={{ background: "none", border: "none", color: T.accent, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "Inter, sans-serif" }}>View all</button>
                )}
              </div>
              {assessmentsLoading ? (
                <p style={{ margin: 0, fontSize: 13, color: T.inkFaint }}>Loading…</p>
              ) : pendingRows.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: T.inkFaint }}>Nothing pending. You're all caught up.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {pendingRows.slice(0, 4).map(({ issue, assessment }) => {
                    const due = formatDueDate(issue.dueDate);
                    return (
                      <div
                        key={issue.id}
                        onClick={() => navigate(`/learner-portal/assessments/${issue.id}`)}
                        style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", padding: "10px 8px", borderRadius: 10, borderLeft: `3px solid ${due?.overdue ? "#DC2626" : T.accentMid}` }}
                      >
                        <div style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: due?.overdue ? "#FEF2F2" : T.tintBg, display: "flex", alignItems: "center", justifyContent: "center", color: due?.overdue ? "#DC2626" : T.accent, flexShrink: 0 }}>
                          {due?.overdue ? <FiAlertCircle size={16} /> : <FiClock size={16} />}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{assessment.name}</p>
                          {due && <p style={{ margin: 0, fontSize: 11.5, color: due.overdue ? "#DC2626" : T.inkMuted, fontWeight: due.overdue ? 700 : 400 }}>{due.label}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Quick Links */}
            <div style={{ ...cardStyle(), padding: 20 }}>
              <h2 style={{ ...sectionHeaderStyle(), marginBottom: 14 }}>Quick Links</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                {NAV_TILES.map((t) => (
                  <div
                    key={t.label}
                    onClick={() => navigate(t.path)}
                    style={{ border: `1px solid ${T.border}`, borderRadius: 12, padding: "14px 16px", cursor: "pointer", display: "flex", alignItems: "center", gap: 12 }}
                  >
                    <div style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: T.tintBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0, color: T.accent }}>{t.icon}</div>
                    <div>
                      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: T.ink }}>{t.label}</p>
                      <p style={{ margin: "1px 0 0", fontSize: 11.5, color: T.inkMuted }}>{t.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right rail */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1, minWidth: 280 }}>
            <DevelopmentalSnapshotCard stage={stage} band={currentBand} nextBand={nextBand} />

            <SideRail hubs={hubs} mentors={mentors} hubsLoading={hubsLoading} mentorsLoading={mentorsLoading} homeLearning={!!activeHomeEnrollment} homeCurriculumName={activeHomeEnrollment?.curriculum?.name} />

            <div style={{ ...cardStyle(), padding: 18 }}>
              <h2 style={{ ...sectionHeaderStyle(), marginBottom: 14 }}>Recently Graded</h2>
              {assessmentsLoading ? (
                <p style={{ margin: 0, fontSize: 12.5, color: T.inkFaint }}>Loading…</p>
              ) : recentlyGraded.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12.5, color: T.inkFaint }}>No feedback yet. Graded work will show up here.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {recentlyGraded.map(({ issue, assessment, submission }) => (
                    <div key={issue.id} onClick={() => navigate(`/learner-portal/assessments/${issue.id}`)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
                      <div style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: "#ECFDF5", display: "flex", alignItems: "center", justifyContent: "center", color: "#059669", flexShrink: 0 }}><FiAward size={15} /></div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{assessment.name}</p>
                        <p style={{ margin: 0, fontSize: 11.5, color: T.inkMuted }}>{submission.totalScore}/{submission.maxScore} · {Math.round((submission.totalScore / (submission.maxScore || 1)) * 100)}%</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
