import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { FiBell, FiAward, FiCalendar, FiCheckCircle, FiFileText, FiUpload, FiCheck, FiMail, FiShare2, FiStar, FiAlertTriangle, FiVolume2 } from "react-icons/fi";
import { useNotifications, useMarkNotificationRead, useMarkAllNotificationsRead } from "../../modules/notifications/hooks/useNotifications";
import EmailNotificationSettings from "./EmailNotificationSettings";

const ICONS = {
  assessment_graded: { Icon: FiCheckCircle, color: "#059669" },
  assessment_submitted: { Icon: FiUpload, color: "#25476a" },
  assessment_reissued: { Icon: FiFileText, color: "#D97706" },
  project_milestone_marked: { Icon: FiCheck, color: "#2e7db5" },
  mentor_review_request: { Icon: FiStar, color: "#D97706" },
  mentor_review_concern: { Icon: FiAlertTriangle, color: "#DC2626" },
  educator_profile_review: { Icon: FiFileText, color: "#2e7db5" },
  educator_profile_published: { Icon: FiCheckCircle, color: "#059669" },
  educator_profile_sent_back: { Icon: FiFileText, color: "#D97706" },
  mentor_requested: { Icon: FiStar, color: "#2e7db5" },
  tot_work_submitted: { Icon: FiUpload, color: "#6D28D9" },
  tot_training_on: { Icon: FiCheckCircle, color: "#059669" },
  tot_place_released: { Icon: FiFileText, color: "#B45309" },
  tot_training_finished: { Icon: FiAward, color: "#6D28D9" },
  session_report_published: { Icon: FiFileText, color: "#7C3AED" },
  level_up: { Icon: FiAward, color: "#feb139" },
  certificate_issued: { Icon: FiAward, color: "#B45309" },
  ranking_badge: { Icon: FiAward, color: "#feb139" },
  ranking_moved_up: { Icon: FiAward, color: "#2e7db5" },
  ranking_weekly: { Icon: FiAward, color: "#25476a" },
  invoice_issued: { Icon: FiFileText, color: "#25476a" },
  payment_reminder: { Icon: FiFileText, color: "#B45309" },
  lead_submitted: { Icon: FiMail, color: "#2e7db5" },
  general_event_invite: { Icon: FiCalendar, color: "#B45309" },
  announcement: { Icon: FiVolume2, color: "#25476a" },
  followup_assigned: { Icon: FiAlertTriangle, color: "#B45309" },
  followup_recheck: { Icon: FiAlertTriangle, color: "#DC2626" },
  announcement_email: { Icon: FiVolume2, color: "#25476a" },
  general_event_registrations: { Icon: FiCalendar, color: "#2e7db5" },
  general_event_ended: { Icon: FiCalendar, color: "#25476a" },
  enquiries_waiting: { Icon: FiMail, color: "#B45309" },
  share_request: { Icon: FiShare2, color: "#25476a" },
  share_accepted: { Icon: FiShare2, color: "#059669" },
  claim_submitted: { Icon: FiFileText, color: "#B45309" },
  claim_awaiting_approval: { Icon: FiFileText, color: "#1D4ED8" },
  claim_progress: { Icon: FiCheck, color: "#2e7db5" },
  claim_approved: { Icon: FiCheckCircle, color: "#059669" },
  claim_paid: { Icon: FiCheckCircle, color: "#059669" },
  claim_ready: { Icon: FiFileText, color: "#2e7db5" },
  claim_rejected: { Icon: FiFileText, color: "#DC2626" },
};

// Where each notification type actually lives, per its own payload (see notification.service.js
// on the server for exactly what each type puts there). `?child=` piggybacks on the
// learner-portal's existing sibling-switcher param (see useLearnerPortalScope.js) so a guardian
// with more than one linked learner lands on the RIGHT child's data even if a different sibling
// was active when the notification arrived — the same URL param the switcher itself already
// reads/writes, not a new mechanism.
function resolveNotificationPath(n) {
  const p = n.payload || {};
  // Digifunzi Connect (modules/connect): every notice carries where it opens.
  if (String(n.type).startsWith("connect_")) return p.route || null;
  switch (n.type) {
    case "assessment_graded":
    case "assessment_reissued":
    case "project_milestone_marked":
      return p.issueId ? `/learner-portal/assessments/${p.issueId}${p.learnerId ? `?child=${p.learnerId}` : ""}` : "/learner-portal/assessments";
    case "assessment_submitted":
      // learnerId: the roster opens on whoever handed in.
      return p.issueId ? `/teacher-portal/assessments/${p.issueId}${p.learnerId ? `?learner=${p.learnerId}` : ""}` : "/teacher-portal/assessments";
    case "mentor_review_request":
      // "How is the mentor doing?" — the family's (or a TOT learner's) Mentor feedback page.
      return p.route || "/parent/feedback";
    case "educator_profile_review":
    case "mentor_requested":
      // An educator's profile to approve, or a family asking for an educator — the educator's page.
      return p.route || "/teachers";
    case "educator_profile_published":
    case "educator_profile_sent_back":
      return p.route || "/teacher-portal/profile?tab=public";
    case "mentor_review_concern":
      // A parent's concern about an educator — the educator's page, to read and resolve it.
      return p.route || "/teachers";
    case "tot_work_submitted":
      // An educator in training's work — the supervisor's "Work to mark", or the admin's.
      return p.route || "/supervisor-portal/marking";
    case "session_report_published":
      return p.reportId ? `/learner-portal/reports/${p.reportId}${p.learnerId ? `?child=${p.learnerId}` : ""}` : "/learner-portal/reports";
    case "certificate_issued":
      return p.certificateId ? `/learner-portal/certificates/${p.certificateId}${p.learnerId ? `?child=${p.learnerId}` : ""}` : "/learner-portal/profile";
    case "level_up":
      return p.learnerId ? `/learner-portal?child=${p.learnerId}` : "/learner-portal";
    case "invoice_issued":
    case "payment_reminder":
      return p.invoiceId ? `${p.route || "/learner-portal/invoices/"}${p.invoiceId}` : "/learner-portal/invoices";
    case "enquiries_waiting":
      return "/enquiries?status=new";
    // Connect announcements (26 Nov 2026): the reader's own portal's Announcements page.
    case "announcement":
    case "announcement_email":
      return p.route || null;
    // Learner follow-up cases (26 Nov 2026): the reader's own Follow-ups list, opened on the case.
    case "followup_assigned":
    case "followup_recheck":
      return p.route || null;
    // General events: an invitation opens the sign-in pop-up on that event (?event=); the admins'
    // notices open the event's page.
    case "general_event_invite":
    case "general_event_registrations":
    case "general_event_ended":
      return p.route || "/events#general";
    case "lead_submitted":
      // The admin Enquiries page — ?lead= scrolls to and highlights the row (see EnquiriesListPage).
      return p.leadId ? `/enquiries?lead=${p.leadId}` : (p.route || "/enquiries");
    case "share_request":
    case "share_accepted":
      // Another admin asking to share content, or accepting — Settings → Sharing.
      return p.route || "/settings?tab=sharing";
    case "tech_club_signup":
    case "tech_club_child_added":
      // A family joined a club on the website, or a parent added a child — the Tech Clubs page.
      return p.route || "/tech-clubs";
    case "tot_training_on":
    case "tot_place_released":
      // A website TOT sign-up, to the educator: their own learning.
      return p.route || "/learner-portal";
    case "tot_training_finished":
      // To the admins: the educator's page, to make them Active.
      return p.route || "/teachers";
    case "home_learning_signup_paid":
    case "tech_club_signup_paid":
    case "bootcamp_enrollment_paid":
    case "mpesa_payment_unmatched":
      // A website sign-up paid by M-Pesa (open it to place the children), or an M-Pesa payment
      // waiting to be matched in Billing → M-Pesa.
      return p.route || "/billing?tab=mpesa";
    case "claim_submitted":
    case "claim_awaiting_approval":
      // A claim to review — the admin app's Educator Claims page, opened on that claim.
      return p.route || "/claims";
    case "claim_progress":
    case "claim_approved":
    case "claim_paid":
    case "claim_rejected":
    case "claim_ready":
      // News about the educator's own claim (or a module ready to claim) — that course's page in the teacher-portal.
      return p.route || "/teacher-portal/claims";
    case "checkin_assigned":
    case "checkin_invited":
    case "checkin_report_ready":
    case "checkin_due":
    case "checkin_task_assigned":
    case "checkin_task_due":
    // Types from before check-ins were simplified (26 Oct 2026), still in people's bells.
    case "checkin_upcoming":
    case "checkin_today":
    case "checkin_report_overdue":
    case "checkin_missed":
    case "checkin_rescheduled":
    case "checkin_cancelled":
    case "checkin_hub_flagged":
    case "checkin_action_assigned":
    case "checkin_action_overdue":
    case "checkin_action_escalated":
      // Hub check-ins: the check-in's own page (an older follow-up link opens the check-ins page).
      return p.route || "/checkins";
    case "cover_requested":
    case "cover_accepted":
    case "cover_declined":
    case "cover_withdrawn":
    case "cover_cancelled":
      // Session covers — the educator's Covers page (hubs and admins: their overview).
      return p.route || "/teacher-portal/covers";
    case "cover_family_notice":
      return "/learner-portal/timetable";
    case "timetable_changed":
      return p.route || "/learner-portal/timetable";
    case "report_ready":
      // A learner finished a course or module (19 Nov 2026) — the educator's Reports page.
      return p.route || "/teacher-portal/reports";
    case "mentor_standard_below":
      // A mentor below one of the workspace's mentor standards — their page (admin or supervisor).
      return p.route || "/teachers";
    case "mentor_checkin_scheduled":
    case "mentor_checkin_round_scheduled":
    case "mentor_checkin_changed":
    case "mentor_checkin_cancelled":
    case "mentor_checkin_today":
    case "mentor_checkin_report_ready":
    case "mentor_checkin_approved":
      // Parent–mentor check-ins: the check-in's own page in the reader's portal.
      return p.route || "/mentor-checkins";
    case "affiliate_referral":
    case "affiliate_commission":
    case "affiliate_team_commission":
    case "affiliate_team_joined":
    case "affiliate_approved":
    case "affiliate_payout_paid":
    case "affiliate_payout_rejected":
    case "affiliate_target_half":
    case "affiliate_target_met":
    case "affiliate_team_target_met":
      // The affiliate's own Refer & earn page (set by the server for their portal).
      return p.route || "/parent/refer";
    case "ranking_badge":
    case "ranking_moved_up":
    case "ranking_weekly":
      // Class rankings: the child's position page (a parent's login is taken to that child's).
      return p.route || "/learner-portal/position";
    case "expense_submitted":
    case "expense_to_pay":
    case "expense_approved":
    case "expense_returned":
    case "expense_rejected":
    case "expense_paid":
    case "expense_partially_paid":
      // Expenses: the claim, in the app of whoever reads it (set by the server).
      return p.route || "/my-expenses";
    case "affiliate_payout_requested":
    case "affiliate_joined":
    case "affiliate_possible_match":
      return p.route || "/affiliates";
    case "qa_visit_announced":
    case "qa_review_submitted":
    case "qa_visit_due":
    case "qa_review_reply":
      // Quality assurance: the visit's page, in whichever app the person is in (set by the server).
      return p.route || "/qa";
    default:
      return null;
  }
}

function timeAgo(dateStr) {
  const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

// Trigger + createPortal-rendered dropdown, positioned off the trigger's own
// getBoundingClientRect — same pattern Header.jsx's own AdminAvatarPopover already uses, for the
// same reason: MainLayout wraps Header in an `overflow: hidden` container that would otherwise
// clip a normally-positioned dropdown.
export default function NotificationBell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const [showEmailSettings, setShowEmailSettings] = useState(false);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);

  const { data } = useNotifications();
  const items = data?.items || [];
  const unreadCount = data?.unreadCount || 0;
  const { mutate: markRead } = useMarkNotificationRead();
  const { mutate: markAllRead, isPending: markingAll } = useMarkAllNotificationsRead();

  const handleSelect = (n) => {
    if (!n.isRead) markRead(n.id);
    setOpen(false);
    const path = resolveNotificationPath(n);
    // A hub's Account Manager / Training Lead does check-ins inside the hub portal.
    if (path) navigate(path.startsWith("/checkins") && pathname.startsWith("/school-portal") ? `/school-portal${path}` : path);
  };

  const openPanel = () => {
    const rect = triggerRef.current.getBoundingClientRect();
    setPos({ top: rect.bottom + 10, right: window.innerWidth - rect.right - 20 });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (!triggerRef.current?.contains(e.target) && !panelRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      // Keep the panel open while its own notification list is being scrolled. (A resize's
      // target is the window, which isn't a Node — contains() throws on it.)
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [open]);

  return (
    <div style={{ position: "relative" }}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPanel())}
        aria-label="Notifications"
        style={{
          position: "relative", display: "flex", alignItems: "center", justifyContent: "center",
          width: 38, height: 38, border: "none", background: "none", color: "#374151", cursor: "pointer", borderRadius: 10,
        }}
      >
        <FiBell size={22} />
        {unreadCount > 0 && (
          <span
            style={{
              position: "absolute", top: 4, right: 5, minWidth: 16, height: 16, padding: "0 3px",
              borderRadius: 8, backgroundColor: "#DC2626", color: "#fff", fontSize: 10, fontWeight: 700,
              display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Inter, sans-serif",
              border: "2px solid #fff",
            }}
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          style={{
            position: "fixed", top: pos.top, right: pos.right, zIndex: 9999,
            backgroundColor: "#fff", border: "1px solid #E5E7EB", borderRadius: "14px",
            boxShadow: "0 8px 28px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06)",
            width: "360px", maxWidth: "calc(100vw - 32px)", fontFamily: "Inter, sans-serif", overflow: "hidden",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderBottom: "1px solid #F3F4F6" }}>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#111827" }}>Notifications</h3>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllRead()}
                disabled={markingAll}
                style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", color: "#25476a", fontSize: 12, fontWeight: 600, cursor: markingAll ? "default" : "pointer", padding: 0 }}
              >
                <FiCheck size={13} /> Mark all read
              </button>
            )}
          </div>

          <div style={{ maxHeight: "min(55vh, 380px)", overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch" }}>
            {items.length === 0 ? (
              <p style={{ margin: 0, padding: "32px 16px", textAlign: "center", fontSize: 13, color: "#9CA3AF" }}>No notifications yet</p>
            ) : (
              items.map((n) => {
                const { Icon, color } = ICONS[n.type] || { Icon: FiBell, color: "#6B7280" };
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleSelect(n)}
                    style={{
                      display: "flex", alignItems: "flex-start", gap: 10, width: "100%", textAlign: "left",
                      padding: "12px 16px", border: "none", borderBottom: "1px solid #F9FAFB", cursor: "pointer",
                      backgroundColor: n.isRead ? "#fff" : "#F0F7FC", fontFamily: "Inter, sans-serif",
                    }}
                  >
                    <div style={{ width: 30, height: 30, borderRadius: "50%", backgroundColor: `${color}18`, color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <Icon size={14} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 12.5, fontWeight: n.isRead ? 500 : 700, color: "#111827" }}>{n.title}</p>
                      <p style={{ margin: "2px 0 0", fontSize: 12, color: "#6B7280", lineHeight: 1.4 }}>{n.message}</p>
                      <p style={{ margin: "4px 0 0", fontSize: 10.5, color: "#9CA3AF" }}>{timeAgo(n.createdAt)}</p>
                    </div>
                    {!n.isRead && <div style={{ width: 7, height: 7, borderRadius: "50%", backgroundColor: "#25476a", flexShrink: 0, marginTop: 5 }} />}
                  </button>
                );
              })
            )}
          </div>

          <div style={{ borderTop: "1px solid #F3F4F6" }}>
            <button
              type="button"
              onClick={() => setShowEmailSettings((v) => !v)}
              aria-expanded={showEmailSettings}
              style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", padding: "10px 16px", border: "none", background: "none", color: "#25476a", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "Inter, sans-serif" }}
            >
              <FiMail size={13} /> Email settings
            </button>
            {showEmailSettings && <EmailNotificationSettings />}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
