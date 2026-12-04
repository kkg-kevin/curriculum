import { useLayoutEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { FiAward, FiCalendar, FiKey, FiPieChart } from "react-icons/fi";
import Avatar from "../../../components/ui/Avatar";
import { T } from "../../learner-portal/components/profile/theme";
import { useLearnerPortalScope } from "../../learner-portal/hooks/useLearnerPortalScope";
import { setActiveLearnerId } from "../../learner-portal/utils/activeLearner";
import { childPath } from "../parentPaths";
import { childLabels } from "../childNames";
import { childColor } from "../components/childColors";
import { relativeDay } from "../format";

// One child, seen by their parent (/parent/children/:childId). Redesigned 4 Dec 2026: a header
// that stays the same on every page of the child (their photo, name, hub and class, next session,
// their login, and the other children to move to), then three tabs: Overview (their learner
// profile, unchanged), Progress (class position and how they're doing) and Connect. The
// learner-portal pages and data hooks are reused, scoped to this child the way the learner portal
// scopes them (the X-Active-Learner-Id header, activeLearner.js), and given `viewOnly` and
// `portalBase` so they link within the parent portal and never offer to do the child's work.
export default function ParentChildLayout() {
  const { childId } = useParams();
  const { pathname } = useLocation();
  const base = childPath(childId);
  const rest = pathname.slice(base.length);
  const inConnect = rest === "/connect";
  const inProgress = rest === "/position" || rest === "/analytics";
  const parent = useOutletContext();
  const queryClient = useQueryClient();
  const [readyFor, setReadyFor] = useState(null);

  // Requests made from here on are about this child.
  setActiveLearnerId(childId);
  // The learner-portal queries aren't keyed by child, so moving to another child drops what was
  // cached for the last one (only once its pages are gone; nothing still shows it).
  useLayoutEffect(() => {
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "parent" && q.getObserversCount() === 0 });
    setReadyFor(childId);
  }, [childId, queryClient]);

  const scope = useLearnerPortalScope();
  const index = parent.children.findIndex((c) => c.id === childId);
  const child = parent.children[index] || null;

  if (!parent.overviewLoading && !child) {
    return <p style={{ fontFamily: "Inter, sans-serif", color: T.inkMuted }}>This child isn&apos;t linked to your account. <Link to="/parent">Back to your family</Link></p>;
  }

  const labels = childLabels(parent.children);
  const ready = child && readyFor === childId && scope.learner?.id === childId;
  const first = child?.firstName || "your child";
  const hub = scope.hubs?.find((h) => h.id === scope.selectedHubId) || child?.hubs?.[0];
  const childHub = child?.hubs?.find((h) => h.id === hub?.id) || child?.hubs?.[0];
  const next = child?.nextSession;

  const tabs = [
    { to: base, label: "Overview", active: !inProgress && !inConnect && rest !== "/login" },
    { to: childPath(childId, "/position"), label: "Progress", active: inProgress },
    // Digifunzi Connect: what the child shares and who they talk to (modules/connect).
    { to: childPath(childId, "/connect"), label: "Connect", active: inConnect },
  ];

  return (
    <div style={{ fontFamily: "Inter, sans-serif" }}>
      <style>{`
        .pc-tabs { display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid #E5E7EB; margin: 4px 0 18px; }
        .pc-tabs::-webkit-scrollbar { display: none; }
        .pc-tab { flex-shrink: 0; display: inline-flex; align-items: center; min-height: 44px; padding: 0 14px; font-size: 14.5px; font-weight: 700; color: #6B7280; text-decoration: none; border-bottom: 2.5px solid transparent; margin-bottom: -1px; white-space: nowrap; }
        .pc-tab:hover { color: #25476a; }
        .pc-tab[aria-current='page'] { color: #111827; font-weight: 800; border-bottom-color: #25476a; }
        .pc-tab:focus-visible, .pc-pill:focus-visible { outline: 2px solid #2e7db5; outline-offset: 2px; border-radius: 8px; }
        .pc-kids { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; margin-bottom: 12px; }
        .pc-kids::-webkit-scrollbar { display: none; }
        @media (max-width: 640px) { .pc-head { padding: 14px !important; } .pc-head h1 { font-size: 20px !important; } }
      `}</style>

      {/* The other children, by their photo (more than one, on a phone or tablet; a laptop has
          them in the sidebar). */}
      {parent.children.length > 1 && parent.isMobile && (
        <nav className="pc-kids no-print" aria-label="Your children">
          {parent.children.map((c, i) => {
            const on = c.id === childId;
            return (
              <Link key={c.id} to={childPath(c.id, inProgress || inConnect ? rest : "")} aria-current={on ? "page" : undefined} className="pc-pill"
                style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 7, padding: "4px 12px 4px 4px", minHeight: 36, borderRadius: 999, textDecoration: "none", fontSize: 13, fontWeight: 800, border: `1.5px solid ${on ? T.accent : T.border}`, background: on ? T.accent : "#fff", color: on ? "#fff" : T.ink }}>
                <Avatar firstName={c.firstName} lastName={c.lastName} photo={c.photo} size={26} borderColor={on ? "#fff" : childColor(i)} />
                {labels.get(c.id)}
              </Link>
            );
          })}
        </nav>
      )}

      {child && (
        <header className="pc-head no-print" style={{ background: "#fff", border: `1px solid ${T.border}`, borderRadius: 18, padding: "16px 20px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <Avatar firstName={child.firstName} lastName={child.lastName} photo={child.photo} size={56} borderColor={childColor(index)} />
          <div style={{ flex: "1 1 240px", minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: T.ink }}>{child.firstName} {child.lastName}</h1>
            <p style={{ margin: "2px 0 0", fontSize: 13, color: T.inkMuted }}>
              {childHub ? `${childHub.name}${childHub.className ? ` · ${childHub.className}` : ""}` : "Not at a learning hub yet"}
            </p>
            {next && (
              <p style={{ margin: "4px 0 0", fontSize: 13, color: T.ink, display: "flex", alignItems: "center", gap: 6 }}>
                <FiCalendar size={13} color={T.accentMid} />
                Next: {relativeDay(next.date)}{next.startTime ? `, ${next.startTime.slice(0, 5)}` : ""}{next.courseName ? ` · ${next.courseName}` : ""}
              </p>
            )}
          </div>
          <Link to={childPath(childId, "/login")} aria-current={rest === "/login" ? "page" : undefined}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 14px", minHeight: 40, borderRadius: 11, textDecoration: "none", fontSize: 13.5, fontWeight: 800, ...(child.hasOwnLogin ? { border: `1.5px solid ${T.border}`, color: T.accent, background: "#fff" } : { background: "#feb139", color: "#25476a" }) }}>
            <FiKey /> {child.hasOwnLogin ? "Their login" : "Set up their login"}
          </Link>
        </header>
      )}

      {/* A child at several hubs: which hub's work to show (Connect isn't per hub). */}
      {ready && !inConnect && scope.hubs?.length > 1 && (
        <div className="no-print" role="group" aria-label="Hub" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: T.inkFaint, textTransform: "uppercase", letterSpacing: "0.05em", marginRight: 2 }}>Hub</span>
          {scope.hubs.map((h) => {
            const on = h.id === scope.selectedHubId;
            return (
              <button key={h.id} type="button" aria-pressed={on} onClick={() => scope.setSelectedHubId(h.id)} className="pc-pill"
                style={{ padding: "6px 12px", minHeight: 34, borderRadius: 999, border: `1.5px solid ${on ? T.accent : T.border}`, background: on ? "#EAF3FA" : "#fff", color: on ? T.accentDeep : T.inkMuted, fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
                {h.name}
              </button>
            );
          })}
        </div>
      )}

      <nav className="pc-tabs no-print" aria-label={`${first}'s pages`}>
        {tabs.map((t) => <Link key={t.label} to={t.to} className="pc-tab" aria-current={t.active ? "page" : undefined}>{t.label}</Link>)}
      </nav>

      {/* Progress: their place in class and how they're doing, one switch apart (modules/rankings). */}
      {inProgress && (
        <nav aria-label="Progress" style={{ display: "flex", gap: 6, padding: 4, borderRadius: 14, background: "#fff", border: `1.5px solid ${T.border}`, width: "fit-content", maxWidth: "100%", overflowX: "auto", marginBottom: 16 }}>
          {[
            { to: childPath(childId, "/position"), label: "Class position", icon: FiAward },
            { to: childPath(childId, "/analytics"), label: `How ${first}'s doing`, icon: FiPieChart },
          ].map((it) => (
            <NavLink key={it.to} to={it.to} className="pc-pill"
              style={({ isActive }) => ({ display: "inline-flex", alignItems: "center", gap: 7, padding: "8px 14px", minHeight: 38, borderRadius: 10, textDecoration: "none", whiteSpace: "nowrap", fontWeight: 800, fontSize: 13.5, background: isActive ? T.accent : "transparent", color: isActive ? "#fff" : T.accentDeep })}>
              <it.icon size={14} />{it.label}
            </NavLink>
          ))}
        </nav>
      )}

      {ready
        ? <Outlet context={{ ...scope, child, childIndex: index, viewOnly: true, portalBase: base }} />
        : <div style={{ padding: "60px 20px", textAlign: "center", color: T.inkFaint, fontSize: 14 }}>Loading…</div>}
    </div>
  );
}
