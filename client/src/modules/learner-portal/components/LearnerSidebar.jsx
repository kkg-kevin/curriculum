import { NavLink, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiGrid, FiBook, FiClipboard, FiBarChart2, FiCalendar, FiFileText, FiUser, FiUsers, FiStar, FiAward, FiShare2, FiVolume2, FiLifeBuoy } from "react-icons/fi";
import { homeLearningApi } from "../../home-learning/services/homeLearningApi";
import { techClubApi } from "../../tech-clubs/services/techClubApi";
import { BRAND_NAME, BRAND_LOGO_DARK_BG, BRAND_LOGO_DARK_BG_FILTER } from "../../../branding";
import LogoutButton from "../../../components/ui/LogoutButton";
import { useAuth } from "../../../context/AuthContext";
import { useSidebarHover, SIDEBAR_WIDTH, SIDEBAR_COLLAPSED_WIDTH } from "../../../hooks/useSidebarHover";

const menuItems = [
  { name: "Dashboard",    path: "/learner-portal", icon: FiGrid },
  { name: "My Courses",   path: "/learner-portal/courses", icon: FiBook },
  { name: "Assessments",  path: "/learner-portal/assessments", icon: FiClipboard },
  { name: "Reports",      path: "/learner-portal/reports", icon: FiBarChart2 },
  // One item for their class position and How I'm doing (modules/rankings): it opens on class
  // position, and a switch at the top of either page moves between the two (4 Dec 2026).
  { name: "My progress", path: "/learner-portal/position", icon: FiAward, also: ["/learner-portal/analytics"] },
  // Digifunzi Connect — the learners' community, whatever classes they're in (modules/connect).
  { name: "Connect",      path: "/learner-portal/connect", icon: FiShare2 },
  // A child books a mentor themself with the family's credits (27 Nov 2026).
  { name: "Mentor sessions", path: "/learner-portal/bookings", icon: FiLifeBuoy },
  { name: "Announcements", path: "/learner-portal/announcements", icon: FiVolume2 },
  { name: "Timetable",    path: "/learner-portal/timetable", icon: FiCalendar },
  { name: "Invoices",     path: "/learner-portal/invoices", icon: FiFileText },
  { name: "My Family",    path: "/learner-portal/family", icon: FiUsers },
  { name: "Profile",      path: "/learner-portal/profile", icon: FiUser },
  // A TOT learner rates their trainers (modules/mentor-reviews) — not a child's own login.
  { name: "Rate trainers", path: "/learner-portal/feedback", icon: FiStar },
];

// Parent-only items: a child's own login (username) never sees Invoices or My Family.
const PARENT_ONLY = ["Invoices", "My Family"];

function LearnerSidebar({ isMobile = false, isMobileOpen = false, onClose = () => {} }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const isParentLogin = !!user?.email && !user?.username;
  // My Family only matters to a parent with a Home Learning package or a Tech Club membership.
  const { data: family = [] } = useQuery({
    queryKey: ["home-learning", "family"],
    queryFn: homeLearningApi.getFamily,
    enabled: isParentLogin,
    staleTime: 5 * 60 * 1000,
  });
  const { data: clubFamily = [] } = useQuery({
    queryKey: ["tech-clubs", "family"],
    queryFn: techClubApi.getFamily,
    enabled: isParentLogin,
    staleTime: 5 * 60 * 1000,
  });
  const visibleMenuItems = menuItems.filter((item) => {
    // A TOT learner (an educator in training) pays for their own training: their invoices.
    if (user?.totLearner && item.name === "Invoices") return true;
    if (item.name === "Rate trainers") return !!user?.totLearner;
    // Connect is the children's: an educator in training moderates it from the teacher portal instead.
    if (item.name === "Connect") return !user?.totLearner && !isParentLogin;
    if (item.name === "Mentor sessions") return !!user?.username && !user?.totLearner;
    if (!isParentLogin && PARENT_ONLY.includes(item.name)) return false;
    if (item.name === "My Family" && family.length === 0 && clubFamily.length === 0) return false;
    return true;
  });
  const { expanded, handlers } = useSidebarHover(!isMobile);
  const isCollapsed = !isMobile && !expanded;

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
        className="no-print"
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
          {visibleMenuItems.map((item) => {
            const Icon = item.icon;
            const alsoHere = (item.also || []).some((p) => pathname === p || pathname.startsWith(`${p}/`));
            return (
              <NavLink
                key={item.name}
                to={item.path}
                end={item.path === "/learner-portal"}
                onClick={isMobile ? onClose : undefined}
                title={isCollapsed ? item.name : undefined}
                style={({ isActive: onPath }) => { const isActive = onPath || alsoHere; return {
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  justifyContent: isCollapsed ? "center" : "flex-start",
                  padding: isCollapsed ? "12px" : "12px 18px",
                  marginBottom: "8px",
                  borderRadius: "12px",
                  textDecoration: "none",
                  color: isActive ? "#25476a" : "#fff",
                  fontSize: "15px",
                  fontWeight: isActive ? "700" : "500",
                  backgroundColor: isActive ? "#feb139" : "transparent",
                  transition: "all 0.2s ease",
                }; }}
              >
                {Icon && <Icon size={18} style={{ flexShrink: 0 }} />}
                {!isCollapsed && <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</span>}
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

export default LearnerSidebar;
