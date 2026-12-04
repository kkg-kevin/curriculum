import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { FiUsers, FiX } from "react-icons/fi";
import MentorCheckinsPopup from "../modules/mentor-checkins/components/MentorCheckinsPopup";
import ParentSidebar from "../modules/parent/components/ParentSidebar";
import Header from "../components/ui/Header";
import Footer from "../components/ui/Footer";
import Avatar from "../components/ui/Avatar";
import { useAuth } from "../context/AuthContext";
import { useParentOverview } from "../modules/parent/hooks/useParent";
import { childPath, isParentUser } from "../modules/parent/parentPaths";
import { PARENT_PLACES, childToDoCount, parentPlaceOf, parentTitleOf } from "../modules/parent/parentNav";
import { childLabels } from "../modules/parent/childNames";
import { childColor } from "../modules/parent/components/childColors";
import { SIDEBAR_COLLAPSED_WIDTH } from "../hooks/useSidebarHover";
import GeneralEventPopup from "../modules/general-events/components/GeneralEventPopup";
import AnnouncementPopup from "../modules/announcements/components/AnnouncementPopup";

const MOBILE_BREAKPOINT = 900;

// The parent portal (/parent): a parent's family view across all their children. A child's own
// login (username) keeps the learner portal; a parent never sees it (LearnerPortalLayout sends
// them here). The family overview loads once here and every page reads it from the outlet.
export default function ParentPortalLayout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const isParent = isParentUser(user);
  const { data: overview, isLoading, isError } = useParentOverview();
  const [isMobile, setIsMobile] = useState(() => (typeof window !== "undefined" ? window.innerWidth < MOBILE_BREAKPOINT : false));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [childrenSheet, setChildrenSheet] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < MOBILE_BREAKPOINT;
      setIsMobile(mobile);
      if (!mobile) { setSidebarOpen(false); setChildrenSheet(false); }
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  useEffect(() => { setChildrenSheet(false); }, [pathname]);

  const children = useMemo(() => overview?.children || [], [overview]);
  const counts = useMemo(() => ({
    payments: overview?.billing?.openCount || 0,
    child: Object.fromEntries(children.map((c) => [c.id, childToDoCount(c)])),
  }), [overview, children]);

  if (!isParent) return <Navigate to="/learner-portal" replace />;

  const reservedWidth = isMobile ? 0 : SIDEBAR_COLLAPSED_WIDTH;

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <ParentSidebar children={children} counts={counts} isMobile={isMobile} isMobileOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div
        style={{
          marginLeft: reservedWidth,
          width: `calc(100vw - ${reservedWidth}px)`,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#F5F7FA",
          overflow: "hidden",
        }}
      >
        <Header isMobile={isMobile} onMenuClick={() => setSidebarOpen(true)} photo={user?.photo} title={parentTitleOf(pathname, children)} />
        <main style={{ flex: 1, padding: isMobile ? "20px 16px calc(96px + env(safe-area-inset-bottom))" : "28px 32px", minWidth: 0, overflowX: "hidden" }}>
          {isError ? (
            <p style={{ fontFamily: "Inter, sans-serif", color: "#B91C1C", fontSize: 14 }}>Couldn&apos;t load your family. Try refreshing the page.</p>
          ) : (
            <Outlet context={{ overview, children, overviewLoading: isLoading, isMobile }} />
          )}
        </main>
        <Footer />
      </div>
      {isMobile && <BottomBar pathname={pathname} children={children} counts={counts} onChildren={() => setChildrenSheet(true)} />}
      {isMobile && childrenSheet && <ChildrenSheet children={children} counts={counts} onClose={() => setChildrenSheet(false)} />}
      <MentorCheckinsPopup />
      {/* General events: the sign-in pop-up (waits for the check-in pop-ups). */}
      <GeneralEventPopup />
      <AnnouncementPopup />
    </div>
  );
}

// On a phone the main places sit along the bottom, in reach of a thumb. Never all four sides on a
// fixed element (global.css treats that as a dialog).
function BottomBar({ pathname, children, counts, onChildren }) {
  const here = parentPlaceOf(pathname);
  const one = children.length === 1 ? children[0] : null;
  const childWaiting = Object.values(counts.child || {}).reduce((a, b) => a + b, 0);
  const items = [
    PARENT_PLACES[0],
    { key: "children", label: one ? one.firstName : "Children", icon: FiUsers, to: one ? childPath(one.id) : null, count: childWaiting },
    PARENT_PLACES[1],
    PARENT_PLACES[2],
    { ...PARENT_PLACES[3], count: counts.payments },
  ];
  const itemStyle = (active) => ({ position: "relative", flex: 1, display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 2, padding: "5px 0", minHeight: 48, justifyContent: "center", textDecoration: "none", color: active ? "#25476a" : "#94A3B8", fontWeight: 800, fontSize: 11, background: "none", border: 0, cursor: "pointer", fontFamily: "Inter, sans-serif" });
  return (
    <nav aria-label="Parent portal" className="no-print" style={{ position: "fixed", left: 0, bottom: 0, width: "100%", zIndex: 1100, background: "rgba(255,255,255,0.97)", borderTop: "1px solid #E5E7EB", display: "flex", alignItems: "stretch", padding: "4px 4px calc(4px + env(safe-area-inset-bottom))", backdropFilter: "blur(8px)", boxShadow: "0 -4px 16px rgba(15,23,42,0.06)" }}>
      {items.map((p) => {
        const active = here === p.key;
        const Icon = p.icon;
        const inner = (
          <>
            <Icon size={22} strokeWidth={active ? 2.6 : 2} />
            <span style={{ maxWidth: 76, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.label}</span>
            {p.count > 0 && <span style={{ position: "absolute", top: 1, left: "calc(50% + 6px)", minWidth: 18, height: 18, padding: "0 5px", borderRadius: 999, background: "#feb139", color: "#25476a", fontSize: 11, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{p.count}</span>}
          </>
        );
        return p.to
          ? <NavLink key={p.key} to={p.to} end={p.key === "home"} aria-current={active ? "page" : undefined} style={itemStyle(active)}>{inner}</NavLink>
          : <button key={p.key} type="button" onClick={onChildren} aria-haspopup="dialog" aria-current={active ? "page" : undefined} style={itemStyle(active)}>{inner}</button>;
      })}
    </nav>
  );
}

// "Children" on the phone's bottom bar: every child by their photo.
function ChildrenSheet({ children, counts, onClose }) {
  const labels = childLabels(children);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div role="presentation" onClick={onClose} style={{ position: "fixed", top: 0, left: 0, width: "100%", height: "100%", background: "rgba(15,23,42,0.45)", zIndex: 1250 }} />
      <div role="dialog" aria-label="Your children" style={{ position: "fixed", left: 0, bottom: 0, width: "100%", maxHeight: "75vh", overflowY: "auto", zIndex: 1260, background: "#fff", borderRadius: "20px 20px 0 0", padding: "14px 16px calc(18px + env(safe-area-inset-bottom))", fontFamily: "Inter, sans-serif", boxShadow: "0 -12px 40px rgba(15,23,42,0.25)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <strong style={{ fontSize: 16, color: "#111827" }}>Your children</strong>
          <button type="button" onClick={onClose} aria-label="Close" style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid #E5E7EB", background: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><FiX size={18} /></button>
        </div>
        {children.length === 0 && <p style={{ margin: "6px 0", fontSize: 14, color: "#6B7280" }}>Your children appear here once their hub adds them with your email address.</p>}
        {children.map((c, i) => (
          <Link key={c.id} to={childPath(c.id)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 4px", borderTop: i ? "1px solid #F1F5F9" : 0, textDecoration: "none", color: "#111827" }}>
            <Avatar firstName={c.firstName} lastName={c.lastName} photo={c.photo} size={44} borderColor={childColor(i)} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ display: "block", fontSize: 15 }}>{labels.get(c.id)}</strong>
              <span style={{ display: "block", fontSize: 12.5, color: "#6B7280", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.hubs?.[0] ? `${c.hubs[0].name}${c.hubs[0].className ? ` · ${c.hubs[0].className}` : ""}` : "Not at a hub yet"}</span>
            </span>
            {counts.child?.[c.id] > 0 && <span style={{ minWidth: 22, height: 22, padding: "0 6px", borderRadius: 999, background: "#feb139", color: "#25476a", fontSize: 12, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{counts.child[c.id]}</span>}
          </Link>
        ))}
      </div>
    </>
  );
}
