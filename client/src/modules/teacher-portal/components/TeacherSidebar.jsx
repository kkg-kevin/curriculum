import { NavLink, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { connectApi } from "../../connect/services/connectApi";
import { useTeacherDashboard } from "../dashboard/useTeacherDashboard";
import { FiGrid, FiBook, FiClipboard, FiBarChart2, FiCheckSquare, FiCalendar, FiClock, FiRepeat, FiUser, FiHome, FiCreditCard, FiStar, FiHeart, FiGift, FiMessageCircle, FiLifeBuoy, FiShare2, FiVolume2, FiFlag, FiMapPin } from "react-icons/fi";
import { BRAND_NAME, BRAND_LOGO_DARK_BG, BRAND_LOGO_DARK_BG_FILTER } from "../../../branding";
import LogoutButton from "../../../components/ui/LogoutButton";
import { useSidebarHover, SIDEBAR_WIDTH, SIDEBAR_COLLAPSED_WIDTH } from "../../../hooks/useSidebarHover";

// Grouped (3 Dec 2026): teaching, learners and families, then their own things. `badge` names a
// count from the dashboard's summary (useTeacherDashboard): what waits on them on that page.
const menuItems = [
  { name: "Dashboard",       path: "/teacher-portal", icon: FiGrid },
  // From the Digifunzi team (Connect → Announcements, modules/announcements).
  { name: "Announcements",   path: "/teacher-portal/announcements", icon: FiVolume2 },
  { heading: "Teaching" },
  { name: "Timetable",       path: "/teacher-portal/timetable", icon: FiCalendar },
  { name: "Attendance",      path: "/teacher-portal/attendance", icon: FiCheckSquare, badge: "attendance" },
  { name: "Course Content",  path: "/teacher-portal/course-content", icon: FiBook },
  { name: "Assessments",     path: "/teacher-portal/assessments", icon: FiClipboard, badge: "assessments" },
  { name: "Reports",         path: "/teacher-portal/reports", icon: FiBarChart2 },
  { name: "Home Learning",   path: "/teacher-portal/home-learning", icon: FiHome },
  { name: "Covers",          path: "/teacher-portal/covers", icon: FiRepeat, badge: "covers" },
  { heading: "Learners & families" },
  // Learners who need a follow-up from them (modules/followups).
  { name: "Follow-ups",      path: "/teacher-portal/follow-ups", icon: FiFlag, badge: "followups" },
  // Meeting each family of their classes about their child (modules/mentor-checkins).
  { name: "Parent check-ins", path: "/teacher-portal/mentor-checkins", icon: FiMessageCircle, badge: "mentorCheckins" },
  // Sessions families booked with them, to take a stuck learner through (modules/mentor-bookings).
  { name: "Mentor sessions", path: "/teacher-portal/bookings", icon: FiLifeBuoy, badge: "bookings" },
  // What families say — anonymous, from 3 reviews (modules/mentor-reviews).
  { name: "Parent feedback", path: "/teacher-portal/feedback", icon: FiHeart },
  { heading: "You" },
  // The hours families can book them for mentor sessions (modules/availability).
  { name: "My Availability", path: "/teacher-portal/availability", icon: FiClock },
  // Claims and Invoices — two tabs of one page (PaymentsPage), so either address lights it up.
  { name: "Payments",        path: "/teacher-portal/claims", icon: FiCreditCard, also: ["/teacher-portal/invoices", "/teacher-portal/expenses"] },
  { name: "QA Reviews",      path: "/teacher-portal/qa", icon: FiStar, badge: "qa" },
  { name: "Hub Check-ins",   path: "/teacher-portal/checkins", icon: FiMapPin, badge: "checkins" },
  // Digifunzi Connect — only for educators named as moderators (modules/connect).
  { name: "Connect moderation", path: "/teacher-portal/connect", icon: FiShare2, moderatorsOnly: true },
  // Their referral link and commissions (modules/affiliates).
  { name: "Refer & earn",    path: "/teacher-portal/refer", icon: FiGift },
  // One page: their performance, their public profile, teaching and account (tabs).
  { name: "My Profile",      path: "/teacher-portal/profile", icon: FiUser },
];

// An educator who is also in training (TOT) does their own learning in a sign-in of its own — TOT
// learner, chosen at sign-in or in the header's role switcher — never here.

function TeacherSidebar({ isMobile = false, isMobileOpen = false, onClose = () => {} }) {
  const { expanded, handlers } = useSidebarHover(!isMobile);
  const isCollapsed = !isMobile && !expanded;
  const { pathname } = useLocation();
  const connect = useQuery({ queryKey: ["connect", "me"], queryFn: connectApi.me, retry: false, staleTime: 5 * 60 * 1000 });
  const items = menuItems.filter((item) => !item.moderatorsOnly || connect.data?.isModerator);
  const { data: summary } = useTeacherDashboard();
  const badges = summary?.badges || {};

  const heading = (text) => (isCollapsed
    ? <div style={{ height: 1, margin: "6px 10px 10px", background: "rgba(255,255,255,0.15)" }} />
    : <p style={{ margin: "4px 18px 6px", fontSize: 10.5, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "rgba(255,255,255,0.55)" }}>{text}</p>);

  return (
    <>
      {isMobile && isMobileOpen ? (
        <div
          role="presentation"
          onClick={onClose}
          style={{ position: "fixed", inset: 0, backgroundColor: "rgba(15, 23, 42, 0.45)", zIndex: 1200 }}
        />
      ) : null}

      <aside
        {...handlers}
        style={{
          width: isMobile ? "min(86vw, 300px)" : isCollapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH,
          height: "100vh",
          backgroundColor: "#25476a",
          color: "#fff",
          position: "fixed",
          left: isMobile ? (isMobileOpen ? 0 : "-100%") : 0,
          top: 0,
          display: "flex",
          flexDirection: "column",
          fontFamily: "Inter, sans-serif",
          zIndex: 1300,
          transition: "left 0.25s ease, width 0.2s ease",
          boxShadow: isMobile ? "0 18px 60px rgba(0,0,0,0.28)" : expanded ? "8px 0 32px rgba(0,0,0,0.22)" : "none",
          overflowY: "auto",
          overflowX: "hidden",
        }}
      >
        <div style={{ padding: isCollapsed ? "20px 12px" : "20px 24px", borderBottom: "1px solid rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: isMobile || isCollapsed ? "center" : "flex-start", gap: "8px" }}>
          {!isCollapsed && (
            <img src={BRAND_LOGO_DARK_BG} alt={BRAND_NAME} style={{ height: "40px", width: "auto", objectFit: "contain", filter: BRAND_LOGO_DARK_BG_FILTER }} />
          )}

          {isMobile ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close menu"
              style={{ width: "36px", height: "36px", borderRadius: "50%", border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "#fff", cursor: "pointer", fontSize: "18px", flexShrink: 0 }}
            >
              ×
            </button>
          ) : null}
        </div>

        <nav style={{ flex: 1, padding: isCollapsed ? "20px 8px" : "20px 12px" }}>
          {items.map((item) => {
            if (item.heading) return <div key={item.heading} style={{ marginTop: 12 }}>{heading(item.heading)}</div>;
            const Icon = item.icon;
            const alsoActive = (item.also || []).some((p) => pathname === p || pathname.startsWith(`${p}/`));
            const count = item.badge ? Number(badges[item.badge]) || 0 : 0;
            return (
              <NavLink
                key={item.name}
                to={item.path}
                end={item.end || item.path === "/teacher-portal"}
                onClick={isMobile ? onClose : undefined}
                title={isCollapsed ? item.name : undefined}
                style={({ isActive: routeActive }) => {
                  const isActive = routeActive || alsoActive;
                  return {
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  justifyContent: isCollapsed ? "center" : "flex-start",
                  padding: isCollapsed ? "10px" : "10px 18px",
                  marginBottom: "4px",
                  position: "relative",
                  borderRadius: "12px",
                  textDecoration: "none",
                  color: isActive ? "#25476a" : "#fff",
                  fontSize: "14.5px",
                  fontWeight: isActive ? "700" : "500",
                  backgroundColor: isActive ? "#feb139" : "transparent",
                  transition: "all 0.2s ease",
                  };
                }}
              >
                {Icon && <Icon size={18} style={{ flexShrink: 0 }} />}
                {!isCollapsed && <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>{item.name}</span>}
                {count > 0 && (isCollapsed
                  ? <span aria-label={`${count} waiting`} style={{ position: "absolute", top: 6, right: 6, width: 8, height: 8, borderRadius: "50%", background: "#feb139", boxShadow: "0 0 0 2px #25476a" }} />
                  : <span aria-label={`${count} waiting`} style={{ minWidth: 20, height: 20, padding: "0 6px", borderRadius: 999, background: "rgba(254,177,57,0.95)", color: "#1a3550", fontSize: 11, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box" }}>{count > 99 ? "99+" : count}</span>)}
              </NavLink>
            );
          })}
        </nav>

        <div style={{ padding: isCollapsed ? "8px" : "12px", borderTop: "1px solid rgba(255,255,255,0.1)" }}>
          <LogoutButton collapsed={isCollapsed} />
        </div>

        {!isCollapsed && (
          <div style={{ padding: "18px", textAlign: "center", borderTop: "1px solid rgba(255,255,255,0.1)", fontSize: "12px", color: "rgba(255,255,255,0.8)" }}>
            © {new Date().getFullYear()} {BRAND_NAME}
          </div>
        )}
      </aside>
    </>
  );
}

export default TeacherSidebar;
