import { useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation, useOutletContext } from "react-router-dom";
import { PARENT_SECTIONS } from "../parentNav";
import { useHasPackages } from "../hooks/useParent";

// One place of the parent portal that holds several pages (Mentors, Payments, Account): its pages
// as tabs along the top, then the page itself. Each page keeps its own address, so bookmarks and
// notification links still open it.
export default function ParentSectionLayout({ section }) {
  const ctx = useOutletContext();
  const { pathname } = useLocation();
  const hasPackages = useHasPackages();
  const { label, tabs } = PARENT_SECTIONS[section];
  const shown = tabs.filter((t) => !t.packagesOnly || hasPackages || pathname.startsWith(t.to));
  const rowRef = useRef(null);

  // On a phone the row scrolls sideways: keep the open tab in view.
  useEffect(() => {
    const active = rowRef.current?.querySelector("[aria-current='page']");
    active?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [pathname]);

  return (
    <div style={{ fontFamily: "Inter, sans-serif" }}>
      <style>{`
        .pp-tabs { display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid #E5E7EB; margin-bottom: 20px; }
        .pp-tabs::-webkit-scrollbar { display: none; }
        .pp-tab { flex-shrink: 0; display: inline-flex; align-items: center; min-height: 44px; padding: 0 14px; font-size: 14.5px; font-weight: 700; color: #6B7280; text-decoration: none; border-bottom: 2.5px solid transparent; margin-bottom: -1px; white-space: nowrap; }
        .pp-tab:hover { color: #25476a; }
        .pp-tab[aria-current='page'] { color: #111827; font-weight: 800; border-bottom-color: #25476a; }
        .pp-tab:focus-visible { outline: 2px solid #2e7db5; outline-offset: -2px; border-radius: 6px; }
      `}</style>
      <nav ref={rowRef} className="pp-tabs no-print" aria-label={label}>
        {shown.map((t) => <NavLink key={t.to} to={t.to} end className="pp-tab">{t.label}</NavLink>)}
      </nav>
      <Outlet context={ctx} />
    </div>
  );
}
