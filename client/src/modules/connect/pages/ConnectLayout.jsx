import { useCallback, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiHome, FiCompass, FiMessageCircle, FiUser, FiPlus, FiShield, FiEdit3, FiTool, FiFlag, FiChevronRight } from "react-icons/fi";
import { connectApi } from "../services/connectApi";
import { C, FONT, card, btn, iconBtn, ErrorBox, Loading, ConnectStyles, Modal, CountDot, useNarrow, CONNECT_BASE } from "../components/kit";
import { Composer } from "../components/posts";
import { ProjectForm } from "./ProjectPages";
import { HERO_GRADIENT } from "../../../theme/brand";

export { CONNECT_BASE };

export const useConnectMe = () => useQuery({ queryKey: ["connect", "me"], queryFn: connectApi.me, staleTime: 60 * 1000 });

// Four places, like a photo app (4 Dec 2026): Home (the feed), Explore (communities, challenges,
// projects, people), Messages and Me. Every older address still opens; it just lights up the place
// it now belongs to.
const EXPLORE_PATHS = ["/explore", "/communities", "/challenges", "/projects", "/people"];
function sectionOf(pathname, myId) {
  const rest = pathname.slice(CONNECT_BASE.length) || "/";
  if (rest === "/profile" || (myId && rest === `/people/${myId}`)) return "me";
  if (rest.startsWith("/messages")) return "messages";
  if (EXPLORE_PATHS.some((p) => rest === p || rest.startsWith(`${p}/`))) return "explore";
  if (rest.startsWith("/rules")) return "rules";
  return "home";
}

const PLACES = [
  { key: "home", label: "Home", to: "", icon: FiHome },
  { key: "explore", label: "Explore", to: "/communities", icon: FiCompass, count: (n) => n.communityInvites || 0 },
  { key: "messages", label: "Messages", to: "/messages", icon: FiMessageCircle, count: (n) => n.unreadMessages || 0 },
  { key: "me", label: "Me", to: "/profile", icon: FiUser, count: (n) => (n.connectionRequests || 0) + (n.projectInvites || 0) },
];

// Digifunzi Connect for a learner (their own login): a slim top line, the four places (tabs on a
// computer, a bar along the bottom on a phone), Create, then the page.
// Connect is the learner's whatever classes they're in: nothing here looks at enrolment.
export default function ConnectLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const phone = useNarrow(760);
  const me = useConnectMe();
  const counts = useQuery({
    queryKey: ["connect", "counts"],
    queryFn: connectApi.counts,
    enabled: me.data?.status === "active" || me.data?.status === "suspended",
    refetchInterval: 30 * 1000,
  });
  const myCommunities = useQuery({ queryKey: ["connect", "communities", "mine"], queryFn: () => connectApi.communities({ mine: 1 }), enabled: me.data?.status === "active" });
  // What Create is showing: null, "menu", "post" or "project"; `communityId` when posting in one.
  const [create, setCreate] = useState(null);
  const openCreate = useCallback((what = "menu", opts = {}) => setCreate({ what, ...opts }), []);
  const close = () => setCreate(null);

  if (me.isLoading) return <Loading rows={2} />;
  if (me.error) return <ErrorBox error={me.error} onRetry={me.refetch} />;
  const data = me.data;
  if (data.status === "not_member") return <div className="cx"><ConnectStyles /><NotOnYet firstName={data.firstName} /></div>;
  const n = { ...(data.counts || {}), ...(counts.data || {}) };
  const here = sectionOf(pathname, data.profile?.id);
  const canCreate = data.status === "active";

  return (
    <div className="cx" style={{ fontFamily: FONT, color: C.ink, width: "100%", paddingBottom: phone ? "calc(76px + env(safe-area-inset-bottom))" : 0 }}>
      <ConnectStyles />
      {/* The portal's own top bar already says "Digifunzi Connect", so no title here: on a computer
          one row of the four places with Staying safe and Create; on a phone nothing above the page. */}
      {!phone && (
        <header style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16, borderBottom: `1px solid ${C.line}`, minHeight: 50 }}>
          <nav aria-label="Connect" style={{ display: "flex", gap: 4, alignSelf: "stretch" }}>
            {PLACES.map((p) => {
              const active = here === p.key;
              const count = p.count ? p.count(n) : 0;
              return (
                <NavLink key={p.key} to={`${CONNECT_BASE}${p.to}`} aria-current={active ? "page" : undefined}
                  style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "0 12px", textDecoration: "none", fontWeight: 800, fontSize: 14.5, color: active ? C.ink : C.muted, borderBottom: `2.5px solid ${active ? C.navy : "transparent"}`, marginBottom: -1 }}>
                  <p.icon size={17} /> {p.label}{count > 0 && <CountDot n={count} />}
                </NavLink>
              );
            })}
          </nav>
          <span style={{ flex: 1 }} />
          <NavLink to={`${CONNECT_BASE}/rules`} aria-label="Staying safe" title="Staying safe" style={iconBtn({ color: here === "rules" ? C.navy : C.inkSoft })}><FiShield size={20} /></NavLink>
          {canCreate && <button type="button" style={btn("gold", { padding: "8px 16px" })} onClick={() => openCreate()}><FiPlus /> Create</button>}
        </header>
      )}

      {data.status === "suspended" && (
        <div role="status" style={{ ...card, background: C.goldTint, borderColor: C.goldBorder, color: C.goldText, marginBottom: 12, fontWeight: 700 }}>
          You can read Connect, but posting and messages are paused until {new Date(data.suspendedUntil).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.
          {data.suspendedReason ? ` ${data.suspendedReason}` : ""}
        </div>
      )}

      <Outlet context={{ me: data, counts: n, openCreate }} />

      {/* On a phone the four places and Create sit along the bottom, always in reach of a thumb.
          Never all four sides on a fixed element (global.css treats that as a dialog). */}
      {phone && (
        <nav aria-label="Connect" style={{ position: "fixed", left: 0, bottom: 0, width: "100%", zIndex: 1100, background: "rgba(255,255,255,0.97)", borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "space-around", alignItems: "center", padding: "6px 4px calc(6px + env(safe-area-inset-bottom))", backdropFilter: "blur(8px)" }}>
          {[PLACES[0], PLACES[1], "create", PLACES[2], PLACES[3]].map((p) => {
            if (p === "create") {
              return canCreate ? (
                <button key="create" type="button" aria-label="Create" onClick={() => openCreate()} style={{ width: 46, height: 46, borderRadius: 16, border: 0, background: C.gold, color: C.navyDeep, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", boxShadow: "0 4px 12px rgba(254,177,57,0.45)" }}><FiPlus size={24} /></button>
              ) : <span key="create" style={{ width: 46 }} />;
            }
            const active = here === p.key;
            const count = p.count ? p.count(n) : 0;
            return (
              <NavLink key={p.key} to={`${CONNECT_BASE}${p.to}`} aria-label={p.label} aria-current={active ? "page" : undefined}
                style={{ position: "relative", display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 2, minWidth: 56, padding: "4px 0", textDecoration: "none", color: active ? C.navy : C.faint, fontWeight: 800, fontSize: 11 }}>
                <p.icon size={23} strokeWidth={active ? 2.6 : 2} />
                {p.label}
                {count > 0 && <CountDot n={count} style={{ position: "absolute", top: -2, left: "calc(50% + 6px)" }} />}
              </NavLink>
            );
          })}
        </nav>
      )}

      <Modal open={create?.what === "menu"} title="Create" onClose={close} width={460}>
        <div style={{ display: "grid", gap: 8 }}>
          <CreateChoice icon={FiEdit3} title="Post" text="Share something you made, ask a question or post an idea." onClick={() => openCreate("post")} />
          <CreateChoice icon={FiTool} title="Project" text="Start a project and invite a team to build it with you." onClick={() => openCreate("project")} />
          <CreateChoice icon={FiFlag} title="Challenge entry" text="Take part in a challenge that's open now." onClick={() => { close(); navigate(`${CONNECT_BASE}/challenges`); }} />
        </div>
      </Modal>
      <Modal open={create?.what === "post"} title="New post" onClose={close} width={600}>
        {create?.what === "post" && <Composer me={data} communityId={create.communityId || null} communities={myCommunities.data || []} placeholder={create.placeholder} onPosted={close} />}
      </Modal>
      {create?.what === "project" && <ProjectForm open onClose={close} me={data} />}
    </div>
  );
}

function CreateChoice({ icon: Icon, title, text, onClick }) {
  return (
    <button type="button" onClick={onClick} style={{ display: "flex", gap: 12, alignItems: "center", textAlign: "left", padding: "12px 12px", borderRadius: 14, border: `1px solid ${C.line}`, background: "#fff", cursor: "pointer", fontFamily: FONT, color: C.ink, minHeight: 64 }}>
      <span style={{ width: 44, height: 44, borderRadius: 14, background: C.navyTint, color: C.navy, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon size={21} /></span>
      <span style={{ flex: 1, minWidth: 0 }}><strong style={{ display: "block", fontSize: 15.5 }}>{title}</strong><span style={{ fontSize: 13, color: C.muted }}>{text}</span></span>
      <FiChevronRight color={C.faint} />
    </button>
  );
}

function NotOnYet({ firstName }) {
  return (
    <div style={{ fontFamily: FONT, width: "100%" }}>
      <div style={{ background: HERO_GRADIENT, borderRadius: 24, padding: "28px 26px", color: "#fff" }}>
        <div style={{ fontSize: 12, fontWeight: 900, letterSpacing: "0.12em", textTransform: "uppercase", color: C.gold }}>Digifunzi Connect</div>
        <h1 style={{ margin: "6px 0 8px", fontSize: 28 }}>Learn together. Build together. Innovate together.</h1>
        <p style={{ margin: 0, opacity: 0.92, lineHeight: 1.6 }}>
          Connect is where Digifunzi learners share what they make, ask for help, join communities like Robotics or Python,
          team up on projects and take on challenges, and it stays yours after your classes and bootcamps end.
        </p>
      </div>
      <div style={{ ...card, marginTop: 14, lineHeight: 1.6 }}>
        <h2 style={{ marginTop: 0, fontSize: 19 }}>Almost there{firstName ? `, ${firstName}` : ""}</h2>
        <p style={{ color: C.muted }}>
          Connect opens once you&apos;re at a Digifunzi learning hub. Ask your teacher, then come back here.
        </p>
      </div>
    </div>
  );
}
