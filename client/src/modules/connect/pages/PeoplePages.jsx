import { useState } from "react";
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { FiUserPlus, FiUserCheck, FiMessageCircle, FiSearch, FiAward, FiShield, FiTool, FiEdit2, FiCheck, FiStar, FiPlus } from "react-icons/fi";
import { askConfirm } from "../../../components/ui/AskDialog";
import { connectApi, mediaUrl } from "../services/connectApi";
import { CONNECT_BASE, C, card, Modal, UnderlineTabs, ScrollRow, CountDot, BackLink, btn, pill, input, label, Chip, Chips, Empty, ErrorBox, Loading, MemberAvatar, IconFor, ReportDialog, MoreMenu, PlainText, errorOf, useNarrow } from "../components/kit";
import { PostList, usePostPages, labelOf } from "./FeedPages";

const base = CONNECT_BASE;
const TABS = [{ key: "discover", label: "Find people" }, { key: "requests", label: "Requests" }, { key: "connections", label: "My connections" }, { key: "blocked", label: "Blocked & muted" }];

export function PeoplePage() {
  const { me } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get("tab")) ? params.get("tab") : "discover";
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {TABS.map((t) => <Chip key={t.key} active={tab === t.key} onClick={() => setParams({ tab: t.key })}>{t.label}{t.key === "requests" && me.counts?.connectionRequests ? ` (${me.counts.connectionRequests})` : ""}</Chip>)}
      </div>
      {tab === "discover" && <Discover me={me} />}
      {(tab === "requests" || tab === "connections") && <Connections tab={tab} />}
      {tab === "blocked" && <Blocked />}
    </div>
  );
}

function Discover({ me }) {
  const [q, setQ] = useState("");
  const [interest, setInterest] = useState("");
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["connect", "people", q, interest, page], queryFn: () => connectApi.people({ q, interest, page }), placeholderData: (prev) => prev });
  return (
    <>
      <div style={{ position: "relative" }}>
        <FiSearch style={{ position: "absolute", left: 12, top: 12, color: C.faint }} />
        <input aria-label="Search people" placeholder="Search by name" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ ...input, paddingLeft: 34 }} />
      </div>
      <Chips options={me.catalogue.interests} value={interest} onChange={(v) => { setInterest(v); setPage(1); }} all="Any interest" />
      {list.isLoading ? <Loading rows={2} /> : list.error ? <ErrorBox error={list.error} /> : list.data.items.length ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 10 }}>
            {list.data.items.map((p) => (
              <Link key={p.id} to={`${base}/people/${p.id}`} style={{ ...card, textDecoration: "none", color: C.ink, display: "grid", gap: 8, justifyItems: "center", textAlign: "center" }}>
                <MemberAvatar card={p} size={64} />
                <strong>{p.displayName}</strong>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "center" }}>
                  {p.interests.slice(0, 3).map((k) => <span key={k} style={pill(p.shared.includes(k) ? "good" : "neutral")}>{labelOf(me, k)}</span>)}
                </div>
                {p.connection?.status === "accepted" && <span style={pill("good")}><FiUserCheck size={11} /> Connected</span>}
              </Link>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            {page > 1 && <button type="button" style={btn("ghost")} onClick={() => setPage((n) => n - 1)}>Back</button>}
            {list.data.hasMore && <button type="button" style={btn("ghost")} onClick={() => setPage((n) => n + 1)}>More people</button>}
          </div>
        </>
      ) : <Empty icon="users" title="Nobody found">Try another interest or name.</Empty>}
    </>
  );
}

function Connections({ tab }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["connect", "connections"], queryFn: connectApi.connections });
  const answer = useMutation({
    mutationFn: ({ id, accept }) => connectApi.respondConnection(id, accept),
    onSuccess: (r) => { toast.success(r.status === "accepted" ? "You're connected!" : "Request declined"); qc.invalidateQueries({ queryKey: ["connect"] }); },
    onError: (e) => toast.error(errorOf(e)),
  });
  if (list.isLoading) return <Loading rows={2} />;
  if (list.error) return <ErrorBox error={list.error} />;
  const rows = tab === "requests" ? list.data.incoming : list.data.connections;
  if (!rows.length && !(tab === "requests" && list.data.outgoing.length)) {
    return <Empty icon="users" title={tab === "requests" ? "No requests" : "No connections yet"}>{tab === "requests" ? "When someone wants to connect, it shows here." : "Find people who like what you like and send them a request."}</Empty>;
  }
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {rows.map((r) => (
        <div key={r.id} style={{ ...card, display: "flex", gap: 10, alignItems: "center", padding: 12 }}>
          <MemberAvatar card={r.member} size={40} />
          <Link to={`${base}/people/${r.member?.id}`} style={{ flex: 1, fontWeight: 800, color: C.ink }}>{r.member?.displayName}</Link>
          {tab === "requests" ? <>
            <button type="button" style={btn("primary")} onClick={() => answer.mutate({ id: r.id, accept: true })}>Accept</button>
            <button type="button" style={btn("ghost")} onClick={() => answer.mutate({ id: r.id, accept: false })}>Decline</button>
          </> : <span style={pill("good")}>Connected</span>}
        </div>
      ))}
      {tab === "requests" && list.data.outgoing.length > 0 && (
        <p style={{ color: C.muted, fontSize: 13.5 }}>Waiting for: {list.data.outgoing.map((r) => r.member?.displayName).join(", ")}</p>
      )}
    </div>
  );
}

function Blocked() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["connect", "blocks"], queryFn: connectApi.blocks });
  const undo = async (row) => {
    try { await (row.kind === "block" ? connectApi.block(row.member.id, false) : connectApi.mute(row.member.id, false)); qc.invalidateQueries({ queryKey: ["connect"] }); } catch (e) { toast.error(errorOf(e)); }
  };
  if (list.isLoading) return <Loading rows={1} />;
  if (!list.data?.length) return <Empty icon="shield" title="Nobody blocked or muted">Blocking someone stops them messaging you and hides their posts. Muting just hides their posts from your feed.</Empty>;
  return list.data.map((r) => (
    <div key={`${r.kind}${r.member?.id}`} style={{ ...card, display: "flex", gap: 10, alignItems: "center", padding: 12 }}>
      <MemberAvatar card={r.member} size={36} />
      <strong style={{ flex: 1 }}>{r.member?.displayName}</strong>
      <span style={pill(r.kind === "block" ? "danger" : "neutral")}>{r.kind === "block" ? "Blocked" : "Muted"}{r.byParent ? " by your parent" : ""}</span>
      {!r.byParent && <button type="button" style={btn("ghost")} onClick={() => undo(r)}>{r.kind === "block" ? "Unblock" : "Unmute"}</button>}
    </div>
  ));
}

// ── Profiles (4 Dec 2026): one layout for me and for others, like a photo app ──────────────────────
// Picture and figures on top (posts · connections · communities), name, about and interests, the
// buttons, then three tabs: Posts · Projects · Badges.
export function PersonPage() {
  const { me } = useOutletContext();
  const { memberId } = useParams();
  if (memberId === me.profile?.id) return <MyProfilePage />;
  return <Profile memberId={memberId} me={me} />;
}

const PROFILE_TABS = ["posts", "projects", "badges"];

function useProfileTab() {
  const [params, setParams] = useSearchParams();
  const tab = PROFILE_TABS.includes(params.get("tab")) ? params.get("tab") : "posts";
  return [tab, (k) => setParams(k === "posts" ? {} : { tab: k }, { replace: true })];
}

function ProfileHeader({ avatar, name, d, me, sub, actions, extra }) {
  const phone = useNarrow(640);
  const stat = (n, text, to) => {
    const inner = <><strong style={{ display: "block", fontSize: phone ? 17 : 18, color: C.ink }}>{n}</strong><span style={{ fontSize: 12.5, color: C.muted }}>{text}</span></>;
    const look = { textAlign: phone ? "center" : "left", textDecoration: "none", minWidth: 0 };
    return to ? <Link to={to} style={look}>{inner}</Link> : <span style={look}>{inner}</span>;
  };
  const stats = (
    <div style={{ display: "flex", gap: phone ? 0 : 28, justifyContent: phone ? "space-around" : "flex-start", flex: phone ? 1 : "none" }}>
      {stat(d.postCount ?? 0, d.postCount === 1 ? "post" : "posts")}
      {stat(d.connectionCount ?? 0, d.connectionCount === 1 ? "connection" : "connections", d.isMe ? `${base}/people?tab=connections` : null)}
      {stat(d.communities.length, d.communities.length === 1 ? "community" : "communities", d.isMe ? `${base}/communities` : null)}
    </div>
  );
  return (
    <header style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: phone ? 16 : 32, alignItems: "center" }}>
        <MemberAvatar card={avatar} size={phone ? 80 : 120} />
        {phone ? stats : (
          <div style={{ display: "grid", gap: 12, minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 22, lineHeight: 1.2 }}>{name}</h1>
              {actions}
            </div>
            {stats}
            <ProfileAbout d={d} me={me} sub={sub} />
          </div>
        )}
      </div>
      {phone && <>
        <div><h1 style={{ margin: 0, fontSize: 18 }}>{name}</h1><ProfileAbout d={d} me={me} sub={sub} /></div>
        {actions && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
      </>}
      {extra}
    </header>
  );
}

function ProfileAbout({ d, me, sub }) {
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 2 }}>
      {d.bio ? <PlainText style={{ color: C.inkSoft, fontSize: 14.5 }}>{d.bio}</PlainText> : sub}
      {(d.interests.length > 0 || d.skills.length > 0) && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {d.skills.map((k) => <span key={`s${k}`} title="Good at" style={pill("strong")}><FiStar size={11} /> {labelOf(me, k)}</span>)}
          {d.interests.filter((k) => !d.skills.includes(k)).map((k) => <span key={k} style={pill("info")}>{labelOf(me, k)}</span>)}
        </div>
      )}
    </div>
  );
}

function ProfileTabs({ d, me, posts, isMe, openCreate }) {
  const [tab, setTab] = useProfileTab();
  const badges = [...d.badges, ...d.classBadges];
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <UnderlineTabs value={tab} onChange={setTab} items={[
        { key: "posts", label: "Posts" },
        { key: "projects", label: `Projects${d.projects.length ? ` · ${d.projects.length}` : ""}` },
        { key: "badges", label: `Badges${badges.length ? ` · ${badges.length}` : ""}` },
      ]} />
      {tab === "posts" && <PostList query={posts} me={me} emptyText={isMe ? "Your posts show here." : `${d.displayName} hasn't posted yet.`}
        emptyAction={isMe && me.status === "active" && <button type="button" style={btn("primary")} onClick={() => openCreate("post")}>Write a post</button>} />}
      {tab === "projects" && (
        d.projects.length || isMe ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(46%, 200px), 1fr))", gap: 8 }}>
            {isMe && me.status === "active" && (
              <button type="button" onClick={() => openCreate("project")} style={{ aspectRatio: "1 / 1", borderRadius: 14, border: `2px dashed ${C.navyBorder}`, background: C.canvas, color: C.navy, fontWeight: 800, fontFamily: "inherit", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
                <FiPlus size={26} /> Start a project
              </button>
            )}
            {d.projects.map((p) => (
              <Link key={p.id} to={`${base}/projects/${p.id}`} style={{ position: "relative", aspectRatio: "1 / 1", borderRadius: 14, overflow: "hidden", textDecoration: "none", color: "#fff", background: `linear-gradient(135deg, ${C.navy}, ${C.sky})` }}>
                {p.cover ? <img src={mediaUrl(p.cover.url)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}><FiTool size={30} /></span>}
                <span style={{ position: "absolute", left: 0, bottom: 0, width: "100%", padding: "22px 10px 8px", background: "linear-gradient(transparent, rgba(15,23,42,0.75))", fontWeight: 800, fontSize: 13.5, lineHeight: 1.25 }}>
                  {p.showcased && <FiStar size={12} style={{ marginRight: 4, color: C.gold }} />}{p.title}
                </span>
              </Link>
            ))}
          </div>
        ) : <Empty icon="tool" title="No projects yet">{d.displayName}'s projects show here.</Empty>
      )}
      {tab === "badges" && (
        <div style={{ display: "grid", gap: 18 }}>
          {badges.length ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 10 }}>
              {badges.map((b) => (
                <div key={b.key} title={b.description} style={{ textAlign: "center", padding: "12px 8px", borderRadius: 14, background: C.goldTint }}>
                  <span style={{ width: 46, height: 46, borderRadius: "50%", background: C.gold, color: C.navyDeep, display: "inline-flex", alignItems: "center", justifyContent: "center" }}><IconFor name={b.icon} size={21} /></span>
                  <div style={{ fontWeight: 800, fontSize: 12.5, marginTop: 6, color: C.goldText, lineHeight: 1.25 }}>{b.label}</div>
                </div>
              ))}
            </div>
          ) : <Empty icon="award" title="No badges yet">{isMe ? "Take part in challenges, help others and share your projects to earn badges." : "Badges show here once they're earned."}</Empty>}
          {d.certificates?.length > 0 && (
            <section>
              <h3 style={{ margin: "0 0 6px", fontSize: 13.5, fontWeight: 900, color: C.muted }}><FiAward style={{ verticalAlign: -2 }} /> Completed</h3>
              {d.certificates.map((c) => <div key={c.id} style={{ padding: "6px 0", fontWeight: 700, borderBottom: `1px solid ${C.line}` }}>{c.title} <span style={{ color: C.muted, fontWeight: 600, fontSize: 13 }}>· {c.kindLabel}</span></div>)}
            </section>
          )}
          {d.communities.length > 0 && (
            <section>
              <h3 style={{ margin: "0 0 8px", fontSize: 13.5, fontWeight: 900, color: C.muted }}>Communities</h3>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{d.communities.map((c) => <Link key={c.id} to={`${base}/communities/${c.slug}`} style={{ ...pill("strong"), textDecoration: "none" }}>{c.name}</Link>)}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function Profile({ memberId, me }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { openCreate } = useOutletContext();
  const [reporting, setReporting] = useState(false);
  const p = useQuery({ queryKey: ["connect", "person", memberId], queryFn: () => connectApi.person(memberId) });
  const posts = usePostPages(["member", memberId], (param) => connectApi.personPosts(memberId, param?.cursor));
  const refresh = () => qc.invalidateQueries({ queryKey: ["connect"] });
  const act = async (fn, ok) => { try { await fn(); if (ok) toast.success(ok); refresh(); } catch (e) { toast.error(errorOf(e)); } };
  const message = async () => { try { const r = await connectApi.startConversation({ memberIds: [memberId] }); navigate(`${base}/messages/${r.id}`); } catch (e) { toast.error(errorOf(e)); } };
  if (p.isLoading) return <Loading rows={2} />;
  if (p.error) return <ErrorBox error={p.error} />;
  const d = p.data;
  const conn = d.connection;
  const active = me.status === "active";
  const small = { padding: "7px 16px" };
  const actions = active ? (
    <>
      {d.blocked ? <button type="button" style={btn("ghost", small)} onClick={() => act(() => connectApi.block(memberId, false), "Unblocked")}>Unblock</button> : <>
        {!conn && <button type="button" style={btn("primary", small)} onClick={() => act(() => connectApi.connect(memberId), "Request sent")}><FiUserPlus /> Connect</button>}
        {conn?.status === "pending" && conn.direction === "outgoing" && <span style={pill("waiting")}>Request sent</span>}
        {conn?.status === "pending" && conn.direction === "incoming" && <button type="button" style={btn("primary", small)} onClick={() => act(() => connectApi.respondConnection(conn.id, true), "You're connected!")}><FiUserCheck /> Accept request</button>}
        {conn?.status === "accepted" && <span style={{ ...btn("ghost", small), cursor: "default" }}><FiUserCheck /> Connected</span>}
        {!d.messageBlocker ? <button type="button" style={btn("ghost", small)} onClick={message}><FiMessageCircle /> Message</button> : null}
      </>}
      <MoreMenu items={[
        conn?.status === "accepted" && { label: "Remove connection", onClick: async () => { if (await askConfirm({ title: "Remove this connection?", confirmLabel: "Remove" })) act(() => connectApi.disconnect(memberId)); } },
        { label: d.muted ? "Unmute" : "Mute (hide their posts)", onClick: () => act(() => connectApi.mute(memberId, !d.muted), d.muted ? "Unmuted" : "Muted") },
        !d.blocked && { label: "Block", danger: true, onClick: async () => { if (await askConfirm({ title: `Block ${d.displayName}?`, message: "They won't be able to message you, and you won't see each other's posts. They aren't told.", confirmLabel: "Block", tone: "danger" })) act(() => connectApi.block(memberId, true), "Blocked"); } },
        { label: "Report", onClick: () => setReporting(true) },
      ]} />
    </>
  ) : null;
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <BackLink onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(`${base}/people`))} />
      <ProfileHeader avatar={d} name={d.displayName} d={d} me={me} actions={actions}
        sub={<span style={{ fontSize: 13, color: C.muted }}>On Connect since {new Date(d.joinedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</span>}
        extra={d.messageBlocker && !d.blocked ? <div style={{ fontSize: 12.5, color: C.muted }}>{d.messageBlocker}</div> : null} />
      <ProfileTabs d={d} me={me} posts={posts} openCreate={openCreate} />
      <ReportDialog open={reporting} onClose={() => setReporting(false)} targetType="member" targetId={memberId} reasons={me.catalogue?.reportReasons || []} what={d.displayName} />
    </div>
  );
}

// ── Me ───────────────────────────────────────────────────────────────────────────────────────────
export function MyProfilePage() {
  const { me, counts = {}, openCreate } = useOutletContext();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const p = useQuery({ queryKey: ["connect", "person", me.profile.id], queryFn: () => connectApi.person(me.profile.id) });
  const posts = usePostPages(["mine"], (param) => connectApi.posts({ scope: "mine", ...(param || {}) }));
  if (p.isLoading) return <Loading rows={2} />;
  if (p.error) return <ErrorBox error={p.error} />;
  const d = { ...p.data, ...me.profile, isMe: true, badges: p.data.badges, classBadges: p.data.classBadges, communities: p.data.communities, projects: p.data.projects };
  const requests = counts.connectionRequests || 0;
  const invites = counts.projectInvites || 0;
  // What's waiting for me, and the rarely needed places, as one row of small links.
  const links = [
    { to: `${base}/people?tab=requests`, label: "Friend requests", n: requests },
    { to: `${base}/projects?view=invites`, label: "Project invitations", n: invites },
    { to: `${base}/people?tab=connections`, label: "My connections" },
    { to: `${base}/people?tab=blocked`, label: "Blocked and muted" },
    { to: `${base}/rules`, label: "Staying safe", icon: FiShield },
  ];
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <ProfileHeader avatar={me.profile} name={me.profile.displayName} d={d} me={me}
        sub={<span style={{ fontSize: 14, color: C.muted }}>Add a few words about you.</span>}
        actions={me.status === "active" ? <button type="button" style={btn("ghost", { padding: "7px 16px" })} onClick={() => setEditing(true)}><FiEdit2 /> Edit profile</button> : null}
        extra={
          <>
            <ScrollRow aria-label="More" style={{ gap: 8 }}>
              {links.map((l) => (
                <Link key={l.label} to={l.to} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 999, flexShrink: 0, textDecoration: "none", fontWeight: 800, fontSize: 13, whiteSpace: "nowrap", minHeight: 36, background: l.n ? C.goldTint : C.track, color: l.n ? C.goldText : C.inkSoft }}>
                  {l.icon && <l.icon size={14} />}{l.label}{l.n > 0 && <CountDot n={l.n} />}
                </Link>
              ))}
            </ScrollRow>
            <p style={{ fontSize: 12.5, color: C.muted, margin: 0 }}><FiShield style={{ verticalAlign: -2 }} /> Others see this name and picture, never your surname, school, class or age.</p>
          </>
        } />
      <ProfileTabs d={d} me={me} posts={posts} isMe openCreate={openCreate} />
      <Modal open={editing} title="Edit profile" onClose={() => setEditing(false)} width={620}>
        {editing && <ProfileEditor me={me} onDone={() => { setEditing(false); qc.invalidateQueries({ queryKey: ["connect"] }); }} />}
      </Modal>
    </div>
  );
}

function ProfileEditor({ me, onDone }) {
  const pr = me.profile;
  const [displayName, setDisplayName] = useState(pr.displayName);
  const [bio, setBio] = useState(pr.bio || "");
  const [interests, setInterests] = useState(pr.interests || []);
  const [skills, setSkills] = useState(pr.skills || []);
  const [avatar, setAvatar] = useState({ icon: pr.avatarChoice?.icon, color: pr.avatarChoice?.color });
  const [showCertificates, setShowCertificates] = useState(pr.showCertificates);
  const save = useMutation({
    mutationFn: () => connectApi.updateProfile({ displayName, bio, interests, skills, avatar, showCertificates }),
    onSuccess: () => { toast.success("Profile saved"); onDone(); },
    onError: (e) => toast.error(errorOf(e, "Couldn't save")),
  });
  const toggle = (list, setList, max) => (k) => setList(list.includes(k) ? list.filter((x) => x !== k) : [...list, k].slice(0, max));
  return (
    <section>
      <label style={{ ...label, marginTop: 0 }} htmlFor="pe-name">Name others see</label>
      <input id="pe-name" maxLength={30} value={displayName} onChange={(e) => setDisplayName(e.target.value)} style={input} />
      <p style={{ fontSize: 12.5, color: C.muted, margin: "4px 0 0" }}>Use your first name or a nickname, never your full name.</p>
      <span style={label}>Picture</span>
      {pr.hasPhoto ? (
        <p style={{ display: "flex", gap: 10, alignItems: "center", margin: 0, color: C.muted, fontSize: 13.5 }}>
          <MemberAvatar card={pr} size={44} /> Your profile photo is your Connect picture. Change it on your Profile page.
        </p>
      ) : (<>
      <p style={{ margin: "0 0 6px", color: C.muted, fontSize: 13 }}>Add a photo on your Profile page to use it here. Until then, pick an avatar.</p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {me.catalogue.avatarIcons.map((icon) => (
          <button key={icon} type="button" aria-label={icon} aria-pressed={avatar.icon === icon} onClick={() => setAvatar((a) => ({ icon, color: a.color || me.catalogue.avatarColors[0] }))} style={{ border: `2px solid ${avatar.icon === icon ? C.gold : "transparent"}`, borderRadius: "50%", padding: 2, background: "none", cursor: "pointer" }}>
            <MemberAvatar card={{ avatar: { icon, color: avatar.color || C.navy } }} size={36} />
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        {me.catalogue.avatarColors.map((color) => (
          <button key={color} type="button" aria-label={`Colour ${color}`} onClick={() => setAvatar((a) => ({ icon: a.icon || "smile", color }))} style={{ width: 28, height: 28, borderRadius: "50%", background: color, border: `3px solid ${avatar.color === color ? C.gold : "#fff"}`, boxShadow: `0 0 0 1px ${C.border}`, cursor: "pointer" }}>{avatar.color === color && <FiCheck color="#fff" />}</button>
        ))}
      </div>
      </>)}
      <label style={label} htmlFor="pe-bio">About me</label>
      <textarea id="pe-bio" rows={3} maxLength={300} value={bio} onChange={(e) => setBio(e.target.value)} style={input} placeholder="What do you like making? What do you want to learn?" />
      <span style={label}>I'm into (up to 8)</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{me.catalogue.interests.map((i) => <Chip key={i.key} active={interests.includes(i.key)} onClick={() => toggle(interests, setInterests, 8)(i.key)}>{i.label}</Chip>)}</div>
      <span style={label}>I'm good at (up to 6)</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{me.catalogue.interests.map((i) => <Chip key={i.key} active={skills.includes(i.key)} onClick={() => toggle(skills, setSkills, 6)(i.key)}>{i.label}</Chip>)}</div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontWeight: 700 }}>
        <input type="checkbox" checked={showCertificates} onChange={(e) => setShowCertificates(e.target.checked)} /> Show the courses and bootcamps I've completed
      </label>
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button type="button" style={btn("primary")} disabled={save.isPending} onClick={() => save.mutate()}>Save</button>
        <button type="button" style={btn("ghost")} onClick={onDone}>Cancel</button>
      </div>
    </section>
  );
}

// ── Staying safe ─────────────────────────────────────────────────────────────────────────────────
export function RulesPage() {
  const rules = [
    ["Be kind", "Say things you'd be happy for your teacher and family to read. Help people, don't make fun of them."],
    ["Keep private things private", "Never share your phone number, email, home address, school, or where you'll be. Connect stops most of these anyway."],
    ["Stay on Connect", "Don't ask people to talk on other apps. Everything here is looked after by Digifunzi's teachers."],
    ["Never meet up", "Don't arrange to meet anyone you know only from Connect. If someone asks, tell a grown-up and report it."],
    ["Share your own work", "Only post pictures and projects that are yours (or your team's). Don't post photos of other people."],
    ["Tell someone", "If anything makes you feel worried or uncomfortable, use Report and tell a grown-up you trust. You won't be in trouble."],
  ];
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <BackLink to={base}>Back to Connect</BackLink>
      <section style={card}>
        <h1 style={{ marginTop: 0, fontSize: 24 }}><FiShield style={{ verticalAlign: -3 }} /> Staying safe on Connect</h1>
        <p style={{ color: C.muted, lineHeight: 1.6 }}>Connect is for Digifunzi learners to learn, build and share together. Teachers look after it, and your parent chose to switch it on for you.</p>
        {rules.map(([title, text], i) => (
          <div key={title} style={{ display: "flex", gap: 12, padding: "12px 0", borderTop: `1px solid ${C.line}` }}>
            <span style={{ width: 32, height: 32, borderRadius: "50%", background: C.gold, color: C.navyDeep, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, flexShrink: 0 }}>{i + 1}</span>
            <div><strong>{title}</strong><div style={{ color: C.inkSoft, lineHeight: 1.5 }}>{text}</div></div>
          </div>
        ))}
        <p style={{ color: C.muted, fontSize: 13.5, marginBottom: 0 }}>Posts that break these rules are taken down. Breaking them again can mean a break from posting and messages.</p>
      </section>
    </div>
  );
}
