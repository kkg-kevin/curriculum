import { NavLink, Navigate, Outlet, useLocation, useOutletContext } from "react-router-dom";
import { CONNECT_BASE, C, FONT, CountDot, ScrollRow, useNarrow } from "../components/kit";

// Explore (4 Dec 2026): everything to find on Connect behind one place, as four words with a line
// under the open one. Each keeps its own address (/communities, /challenges, /projects, /people),
// so links in notifications and older pages still land in the right tab.
const TABS = [
  { to: "/communities", label: "Communities", count: (n) => n.communityInvites || 0 },
  { to: "/challenges", label: "Challenges" },
  { to: "/projects", label: "Projects", count: (n) => n.projectInvites || 0 },
  { to: "/people", label: "People", count: (n) => n.connectionRequests || 0 },
];

export function ExploreLayout() {
  const ctx = useOutletContext();
  const { pathname } = useLocation();
  const phone = useNarrow(760);
  const n = ctx.counts || {};
  return (
    <div style={{ display: "grid", gap: 14, fontFamily: FONT }}>
      {!phone && <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>Explore</h1>}
      <ScrollRow as="nav" aria-label="Explore" activeKey={pathname} style={{ gap: 4, borderBottom: `1px solid ${C.line}` }}>
        {TABS.map((t) => {
          const count = t.count ? t.count(n) : 0;
          return (
            <NavLink key={t.to} to={`${CONNECT_BASE}${t.to}`} end
              style={({ isActive }) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5, padding: phone ? "10px 6px" : "10px 12px", flex: phone ? "1 0 auto" : "0 0 auto", minHeight: 42, textDecoration: "none", fontWeight: 800, fontSize: phone ? 14 : 14.5, whiteSpace: "nowrap", color: isActive ? C.ink : C.muted, borderBottom: `2.5px solid ${isActive ? C.navy : "transparent"}`, marginBottom: -1 })}>
              {t.label}{count > 0 && <CountDot n={count} />}
            </NavLink>
          );
        })}
      </ScrollRow>
      <Outlet context={ctx} />
    </div>
  );
}

// /explore on its own opens the first tab.
export function ExploreIndex() {
  return <Navigate to={`${CONNECT_BASE}/communities`} replace />;
}

// The old feed address (/feed) is Home now; keeps any ?… on the way.
export function FeedRedirect() {
  const { search } = useLocation();
  return <Navigate to={`${CONNECT_BASE}${search}`} replace />;
}
