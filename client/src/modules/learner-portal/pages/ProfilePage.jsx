import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useUpdateLearner } from "../../learners/hooks/useLearners";
import { useLearnerCourses } from "../hooks/useLearnerCourses";
import { useCompetencies, useAgeCategories, useLearnerBandProgress } from "../../curriculum/hooks/useCompetencies";
import { summarizeCoursesProgress } from "../utils/progressStorage";
import { deriveBandJourney } from "../utils/bandJourney";
import { stagePendingReason } from "../../../utils/learnerAge";

import { T, cardStyle, EmptyState, KID, KID_FONT, KidHeading } from "../components/profile/theme";
import ProfileIdentityCard from "../components/profile/ProfileIdentityCard";
import AssessmentActivity from "../components/profile/AssessmentActivity";
import GuardianProfileCard from "../components/profile/GuardianProfileCard";
import PortfolioSnapshot from "../components/profile/PortfolioSnapshot";
import ShareProfileCard from "../components/profile/ShareProfileCard";
import SideRail from "../components/SideRail";
import EditProfileModal from "../components/profile/EditProfileModal";
import EditGuardianProfileModal from "../components/profile/EditGuardianProfileModal";
import PasswordRevealDialog from "../../../components/ui/PasswordRevealDialog";
import ChangePasswordCard from "../../auth/components/ChangePasswordCard";
import EmailNotificationSettings from "../../../components/ui/EmailNotificationSettings";
import ProfileTabs from "../components/profile/ProfileTabs";
import CompetencyProgressGrid from "../components/profile/CompetencyProgressGrid";
import MyCoursesCard from "../components/profile/MyCoursesCard";
import SummaryRow from "../components/profile/SummaryRow";
import FrameworkLegend from "../components/profile/FrameworkLegend";
import CompetenciesTabContent from "../components/profile/CompetenciesTabContent";
import ProgressArcCard from "../components/ProgressArcCard";
import PathwayTabContent from "../components/profile/PathwayTabContent";
import DiagnosticReportCard from "../components/profile/DiagnosticReportCard";
import AssessmentsOverview from "../components/AssessmentsOverview";
import ProjectsOverview from "../components/ProjectsOverview";
import ReportsOverview from "../components/ReportsOverview";
import EarlierProgrammes from "../../learner-moves/components/EarlierProgrammes";
import AchievementsShowcase from "../../certificates/components/AchievementsShowcase";
import { useMyCertificates, useMyCertificateProgress } from "../../certificates/hooks/useCertificates";
import { FiBell, FiBriefcase, FiKey } from "react-icons/fi";
import ThisTermStrip from "../../rankings/components/ThisTermStrip";

// classId-scoped components (AssessmentsOverview, SummaryRow) fall back to showing the
// learner's ENTIRE cross-hub assessment history when classId is undefined — correct for a
// caller that truly wants no scoping, but wrong here: this hub just hasn't had a class
// assigned to this learner yet, so show an explicit empty state instead of leaking other hubs' data.
function NoClassNotice() {
  return (
    <div style={{ ...cardStyle(), padding: "12px 24px" }}>
      <EmptyState icon={FiBriefcase}>You haven't been put in a class at this hub yet. Your assessments will show up here once you are.</EmptyState>
    </div>
  );
}

export default function ProfilePage() {
  const { user, learner, isLoading, hubs, hubsLoading, cls, selectedHub, mentors, mentorsLoading, viewOnly, portalBase, activeHomeEnrollment } = useOutletContext();
  const { mutate: updateLearner, isPending: isSaving } = useUpdateLearner();
  const [activeTab, setActiveTab] = useState("Overview");
  // null | "learner" | "guardian" — which of the two now-separate edit modals is open.
  const [editing, setEditing] = useState(null);
  // { password, name } — shown once after a save that included a new password (learner's own or
  // the guardian's own); only one of the two modals ever sets a password per submit, so a single
  // slot (not a queue) is enough here, unlike CreateLearnerPage/EditLearnerPage which can set both
  // in one go.
  const [passwordReveal, setPasswordReveal] = useState(null);

  // Curriculum-scoped content (courses, competencies) follows whichever hub the portal-wide
  // switcher is currently on — the guardian/identity fields and hub/teacher rail below
  // deliberately don't, since those are meant to always show this learner's whole record, not
  // just one hub's slice. Stage IS hub-specific (see selectedHub.currentStageId's own comment in
  // learner.service.js) — a learner running two different curricula at two hubs genuinely has a
  // different Developmental Stage at each.
  const { data: courses = [], isLoading: coursesLoading } = useLearnerCourses(cls?.curriculumId, cls?.gradeId, learner?.id);
  const { data: competencies = [], isLoading: competenciesLoading } = useCompetencies(cls?.curriculumId);
  const { data: ageCategories = [] } = useAgeCategories(cls?.curriculumId);
  const stage = ageCategories.find((s) => s.id === selectedHub?.currentStageId) || null;
  // "Current Level Summary" now reflects this learner's live standing (Engine 4's per-band
  // completion %, same data the Competencies tab's Band Progress section shows) instead of
  // selectedHub.currentBandId — a value only ever written once, by a diagnostic-placement event,
  // that never updates again as the learner keeps progressing. Both surfaces read the same
  // deriveBandJourney() so they can never disagree with each other.
  const { data: bandProgress = [] } = useLearnerBandProgress(cls?.curriculumId, learner?.id, selectedHub?.id);
  const { current: currentBand, next: nextBand } = useMemo(() => deriveBandJourney(bandProgress), [bandProgress]);

  // A learner's own dedicated login has no email — fall back to username so progress storage
  // (keyed locally per-learner, see progressStorage.js) doesn't collapse into a shared bucket.
  const progressKey = user?.email || user?.username;
  const progressSummary = useMemo(() => summarizeCoursesProgress(progressKey, courses), [progressKey, courses]);

  // Every certificate this learner holds, across hubs — like the identity card above, it's part
  // of their whole record rather than one hub's slice.
  const { data: certificates = [], isLoading: certificatesLoading } = useMyCertificates();
  // What they can earn next, with real progress (sessions done in a course, courses in a pathway).
  const { data: certificateProgress } = useMyCertificateProgress();

  const handleSaveLearner = (formData) => {
    updateLearner({ id: learner.id, data: formData }, {
      onSuccess: () => {
        if (formData.learnerPassword) {
          setPasswordReveal({ password: formData.learnerPassword, name: `${learner.firstName} ${learner.lastName} (learner login)` });
        }
        setEditing(null);
      },
    });
  };

  const handleSaveGuardian = (formData) => {
    updateLearner({ id: learner.id, data: formData }, {
      onSuccess: () => {
        if (formData.password) {
          setPasswordReveal({ password: formData.password, name: formData.guardianName || learner.guardianName });
        }
        setEditing(null);
      },
    });
  };

  if (isLoading) {
    return <div style={{ padding: "60px 20px", textAlign: "center", color: T.inkFaint, fontSize: 14 }}>Loading…</div>;
  }

  if (!learner) {
    return (
      <div style={{ ...cardStyle(), textAlign: "center", padding: "60px 24px" }}>
        <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 700, color: T.ink }}>No learner profile linked yet</h3>
        <p style={{ margin: 0, fontSize: 13, color: T.inkMuted }}>Ask your school to connect this account to a learner record.</p>
      </div>
    );
  }

  return (
    // The learner's own profile is made for young learners: the rounded Nunito font throughout.
    <div style={{ fontFamily: KID_FONT, display: "flex", flexDirection: "column", gap: 18 }}>
      <ProfileIdentityCard
        greeting={viewOnly ? `${learner.firstName}'s profile` : `Hi, ${learner.firstName}!`}
        learner={learner} stage={stage} band={currentBand} nextBand={nextBand} curriculumId={cls?.curriculumId} onEdit={() => setEditing("learner")}
        ownerName={viewOnly ? learner.firstName : null}
        activity={<AssessmentActivity learnerId={learner.id} firstName={learner.firstName} own={!viewOnly} />}
        stageHint={stage ? null : stagePendingReason({ learner, inClass: !!cls?.curriculumId, stages: ageCategories })}
      />

      {/* Only on Overview — Progress Arc otherwise lived further down, inside the Overview tab's
          own content below; moved up here, above Guardian Profile/My Learning Hubs, per the
          product decision this was built for. Still tab-scoped (not shown on Competencies/
          Pathway/etc.) since CompetencyProgressGrid right below it already covers the
          Overview-only Progress Arc + competency summary pairing those other tabs don't need. */}
      {activeTab === "Overview" && <ProgressArcCard curriculumId={cls?.curriculumId} learnerId={learner.id} hubId={selectedHub?.id} />}

      {/* Guardian + Portfolio stack into their own column (matching SideRail's own two stacked
          cards) rather than sitting as three same-row siblings of mismatched height — Guardian
          Profile and Portfolio Snapshot are both short, so left as flex siblings next to
          SideRail's taller stacked pair they just left dead space below them. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1, minWidth: 260 }}>
          <GuardianProfileCard learner={learner} onEdit={() => setEditing("guardian")} />
          <ShareProfileCard learner={learner} />
          <PortfolioSnapshot coursesCompleted={progressSummary.completed} curriculumId={cls?.curriculumId} learnerId={learner.id} classId={cls?.id} hubId={selectedHub?.id} />
        </div>
        {/* The one place in the learner portal for My Learning Hubs and My Teachers & Mentors
            (4 Dec 2026: taken off the dashboard, My Courses, Assessments and Reports). */}
        <SideRail hubs={hubs} mentors={mentors} hubsLoading={hubsLoading} mentorsLoading={mentorsLoading} homeLearning={!!activeHomeEnrollment} homeCurriculumName={activeHomeEnrollment?.curriculum?.name} ownerName={viewOnly ? learner.firstName : null} />
      </div>

      {/* Certificates as achievements: what they have earned (click one to preview it here), and
          what they can earn next. */}
      <AchievementsShowcase certificates={certificates} progress={certificateProgress} isLoading={certificatesLoading} />

      <ProfileTabs active={activeTab} onChange={setActiveTab} />

      {activeTab === "Overview" && (
        <>
          {/* This term — badges and place in each class (modules/rankings). */}
          <ThisTermStrip linkTo={portalBase ? `${portalBase}/position` : "/learner-portal/position"} />

          <CompetencyProgressGrid competencies={competencies} isLoading={competenciesLoading} learnerId={learner.id} curriculumId={cls?.curriculumId} hubId={selectedHub?.id} />

          <DiagnosticReportCard learnerId={learner.id} curriculumId={cls?.curriculumId} />

          <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
            <MyCoursesCard courses={courses} email={progressKey} isLoading={coursesLoading} ownerName={viewOnly ? learner.firstName : null} />
          </div>
        </>
      )}

      {activeTab === "Competencies" && (
        <CompetenciesTabContent competencies={competencies} isLoading={competenciesLoading} learnerId={learner.id} curriculumId={cls?.curriculumId} hubId={selectedHub?.id} />
      )}

      {activeTab === "Pathway" && (
        <>
          <PathwayTabContent learnerId={learner.id} curriculumId={cls?.curriculumId} />
          <DiagnosticReportCard learnerId={learner.id} curriculumId={cls?.curriculumId} />
        </>
      )}

      {activeTab === "Assessments" && (cls ? <AssessmentsOverview classId={cls.id} /> : <NoClassNotice />)}

      {activeTab === "Projects" && <ProjectsOverview classId={cls?.id} learner={learner} />}

      {activeTab === "Reports" && <><ReportsOverview hubId={selectedHub?.id} /><EarlierProgrammes learnerId={learner.id} /></>}

      {cls ? <SummaryRow classId={cls.id} /> : <NoClassNotice />}

      <FrameworkLegend />

      <ChangePasswordCard heading={<KidHeading icon={FiKey} tone={KID.navy}>Change my password</KidHeading>} />

      <div style={{ ...cardStyle(), padding: 22 }}>
        <KidHeading icon={FiBell} tone={KID.gold} as="h3">Email notifications</KidHeading>
        <EmailNotificationSettings padding={0} />
      </div>

      {editing === "learner" && (
        <EditProfileModal learner={learner} isSaving={isSaving} onSave={handleSaveLearner} onClose={() => setEditing(null)} />
      )}
      {editing === "guardian" && (
        <EditGuardianProfileModal learner={learner} isSaving={isSaving} onSave={handleSaveGuardian} onClose={() => setEditing(null)} />
      )}

      <PasswordRevealDialog
        isOpen={!!passwordReveal}
        password={passwordReveal?.password}
        subjectName={passwordReveal?.name}
        onClose={() => setPasswordReveal(null)}
      />
    </div>
  );
}
