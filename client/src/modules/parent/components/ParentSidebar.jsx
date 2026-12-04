import { NavLink, useLocation } from "react-router-dom";
import { BRAND_NAME, BRAND_LOGO_DARK_BG, BRAND_LOGO_DARK_BG_FILTER } from "../../../branding";
import LogoutButton from "../../../components/ui/LogoutButton";
import Avatar from "../../../components/ui/Avatar";
import { useSidebarHover, SIDEBAR_WIDTH, SIDEBAR_COLLAPSED_WIDTH } from "../../../hooks/useSidebarHover";
import { childPath } from "../parentPaths";
import { childColor } from "./childColors";
import { childLabels } from "../childNames";
import { PARENT_PLACES, parentPlaceOf } from "../parentNav";

const linkStyle = (isCollapsed, active) => ({
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 12,
  justifyContent: isCollapsed ? "center" : "flex-start",
  padding: isCollapsed ? "11px" : "11px 16px",
  marginBottom: 6,
  borderRadius: 12,
  textDecoration: "none",
  color: active ? "#25476a" : "#fff",
  fontSize: 15,
  fontWeight: active ? 700 : 500,
  backgroundColor: active ? "#feb139" : "transparent",
  transition: "all 0.2s ease",
});

function SectionLabel({ children, collapsed }) {
  if (collapsed) return <div style={{ height: 1, background: "rgba(255,255,255,0.12)", margin: "10px 6px" }} />;
  return <p style={{ margin: "14px 16px 8px", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "rgba(255,255,255,0.55)" }}>{children}</p>;
}

// A count beside a place (things waiting there); a dot when the rail is folded.
function Count({ n, collapsed, active }) {
  if (!n) return null;
  if (collapsed) return <span aria-hidden="true" style={{ position: "absolute", top: 7, right: 7, width: 9, height: 9, borderRadius: "50%", background: "#feb139", border: "2px solid #25476a" }} />;
  return <span style={{ marginLeft: "auto", minWidth: 22, height: 22, padding: "0 6px", borderRadius: 999, background: active ? "#25476a" : "#feb139", color: active ? "#fff" : "#25476a", fontSize: 12, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n}</span>;
}

// The parent portal's menu (4 Dec 2026): Home, then each child by their photo, then Calendar,
// Mentors, Payments, Announcements and Account. Mentors, Payments and Account each open a page
// with tabs for everything that used to be its own menu item.
export default function ParentSidebar({ children = [], counts = {}, isMobile = false, isMobileOpen = false, onClose = () => {} }) {
  const { pathname } = useLocation();
  const { expanded, handlers } = useSidebarHover(!isMobile);
  const isCollapsed = !isMobile && !expanded;
  const close = isMobile ? onClose : undefined;
  const here = parentPlaceOf(pathname);
  const labels = childLabels(children);

  const place = (p) => {
    const active = here === p.key;
    const Icon = p.icon;
    return (
      <NavLink key={p.key} to={p.to} end={p.key === "home"} onClick={close} title={isCollapsed ? p.label : undefined} aria-current={active ? "page" : undefined} style={linkStyle(isCollapsed, active)}>
        <Icon size={18} style={{ flexShrink: 0 }} />
        {!isCollapsed && <span>{p.label}</span>}
        <Count n={counts[p.key]} collapsed={isCollapsed} active={active} />
      </NavLink>
    );
  };

  return (
    <>
      {isMobile && isMobileOpen ? (
        <div role="presentation" onClick={onClose} style={{ position: "fixed", inset: 0, backgroundColor: "rgba(15, 23, 42, 0.45)", zIndex: 1200 }} />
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
        <div style={{ padding: isCollapsed ? "20px 12px" : "20px 24px", borderBottom: "1px solid rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: isMobile || isCollapsed ? "center" : "flex-start", gap: 8 }}>
          {!isCollapsed && <img src={BRAND_LOGO_DARK_BG} alt={BRAND_NAME} style={{ height: 40, width: "auto", objectFit: "contain", filter: BRAND_LOGO_DARK_BG_FILTER }} />}
          {isMobile ? (
            <button type="button" onClick={onClose} aria-label="Close menu" style={{ width: 36, height: 36, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "#fff", cursor: "pointer", fontSize: 18, flexShrink: 0 }}>×</button>
          ) : null}
        </div>

        <nav aria-label="Parent portal" style={{ flex: 1, padding: isCollapsed ? "16px 8px" : "16px 12px" }}>
          {place(PARENT_PLACES[0])}

          {children.length > 0 && <SectionLabel collapsed={isCollapsed}>{children.length === 1 ? "Your child" : "Your children"}</SectionLabel>}
          {children.map((child, index) => {
            const active = pathname.startsWith(childPath(child.id));
            const label = labels.get(child.id);
            return (
              <NavLink key={child.id} to={childPath(child.id)} onClick={close} title={isCollapsed ? label : undefined} aria-current={active ? "page" : undefined} style={linkStyle(isCollapsed, active)}>
                <Avatar firstName={child.firstName} lastName={child.lastName} photo={child.photo} size={26} borderColor={active ? "#25476a" : childColor(index)} />
                {!isCollapsed && <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>}
                <Count n={counts.child?.[child.id]} collapsed={isCollapsed} active={active} />
              </NavLink>
            );
          })}

          <SectionLabel collapsed={isCollapsed}>Family</SectionLabel>
          {PARENT_PLACES.slice(1).map(place)}
        </nav>

        <div style={{ padding: isCollapsed ? 8 : 12, borderTop: "1px solid rgba(255,255,255,0.1)" }}>
          <LogoutButton collapsed={isCollapsed} />
        </div>
        {!isCollapsed && (
          <div style={{ padding: 18, textAlign: "center", borderTop: "1px solid rgba(255,255,255,0.1)", fontSize: 12, color: "rgba(255,255,255,0.8)" }}>
            © {new Date().getFullYear()} {BRAND_NAME}
          </div>
        )}
      </aside>
    </>
  );
}
