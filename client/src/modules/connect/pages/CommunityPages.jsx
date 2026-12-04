import { useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { FiSearch, FiShield } from "react-icons/fi";
import { askConfirm } from "../../../components/ui/AskDialog";
import { connectApi } from "../services/connectApi";
import { CONNECT_BASE, C, card, Segmented, BackLink, CommunityBubble, btn, pill, input, Empty, ErrorBox, Loading, MemberAvatar, PlainText, errorOf, useNarrow } from "../components/kit";
import { CommunityTile, PostList, usePostPages, useMyCommunities } from "./FeedPages";

const base = CONNECT_BASE;

export function CommunitiesPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["connect", "communities", "all", q], queryFn: () => connectApi.communities({ q }) });
  // Someone who hasn't joined one yet sees them all straight away, rather than an empty list.
  const joinedAny = (list.data || []).some((c) => ["active", "invited", "pending"].includes(c.myStatus));
  const all = params.get("all") === "1" || (!q && list.data && !joinedAny);
  const shown = (list.data || []).filter((c) => all || c.myStatus === "active" || c.myStatus === "invited" || c.myStatus === "pending");
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <Segmented label="Communities" options={[{ key: "mine", label: "Joined" }, { key: "all", label: "All" }]} value={all ? "all" : "mine"} onChange={(k) => setParams(k === "all" ? { all: "1" } : {})} />
        <div style={{ position: "relative", flex: 1, minWidth: 200 }}>
          <FiSearch style={{ position: "absolute", left: 14, top: 13, color: C.faint }} />
          <input aria-label="Search communities" placeholder="Search communities" value={q} onChange={(e) => { setQ(e.target.value); if (!all) setParams({ all: "1" }); }} style={{ ...input, paddingLeft: 38, borderRadius: 999, background: C.canvas }} />
        </div>
      </div>
      {list.isLoading ? <Loading rows={2} /> : list.error ? <ErrorBox error={list.error} /> : shown.length ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))", gap: 10 }}>
          {shown.map((c) => <CommunityTile key={c.id} c={c} />)}
        </div>
      ) : (
        <Empty icon="users" title={all ? "No communities match" : "You haven't joined a community yet"}
          action={!all && <button type="button" style={btn("primary")} onClick={() => setParams({ all: "1" })}>Find communities</button>}>
          {all ? "Try another word." : "Communities are groups for things you love. Python, robots, games and more. Anyone from any class can join."}
        </Empty>
      )}
    </div>
  );
}

export function CommunityPage() {
  const { me, openCreate } = useOutletContext();
  const { slug } = useParams();
  const qc = useQueryClient();
  const narrow = useNarrow(980);
  const [about, setAbout] = useState(false);
  const c = useQuery({ queryKey: ["connect", "community", slug], queryFn: () => connectApi.community(slug) });
  const mine = useMyCommunities();
  const [category, setCategory] = useState("");
  const query = usePostPages(["community", c.data?.id, category], (param) => connectApi.communityPosts(c.data.id, { category, ...(param || {}) }), !!c.data?.id && !!c.data?.canSee);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["connect", "community", slug] }); qc.invalidateQueries({ queryKey: ["connect", "communities"] }); };
  const join = useMutation({ mutationFn: () => connectApi.join(c.data.id), onSuccess: (r) => { toast.success(r.myStatus === "pending" ? "Asked to join" : "Welcome!"); refresh(); }, onError: (e) => toast.error(errorOf(e)) });
  const leave = async () => {
    if (!(await askConfirm({ title: `Leave ${c.data.name}?`, message: "You can join again any time.", confirmLabel: "Leave" }))) return;
    try { await connectApi.leave(c.data.id); refresh(); } catch (e) { toast.error(errorOf(e)); }
  };
  if (c.isLoading) return <Loading rows={2} />;
  if (c.error) return <ErrorBox error={c.error} />;
  const d = c.data;
  const side = (
    <>
      <section>
        <h3 style={sideHead}>About</h3>
        <PlainText style={{ color: C.inkSoft }}>{d.description || "A Digifunzi community."}</PlainText>
        {d.topics?.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>{d.topics.map((t) => <span key={t} style={pill("info")}>{me.catalogue.interests.find((i) => i.key === t)?.label || t}</span>)}</div>}
      </section>
      <section>
        <h3 style={sideHead}><FiShield style={{ verticalAlign: -2 }} /> Looked after by</h3>
        {d.moderators.length ? d.moderators.map((m, i) => <div key={i} style={{ fontWeight: 700, padding: "3px 0" }}>{m.name}</div>) : <p style={{ color: C.muted, margin: 0 }}>Digifunzi's teachers look after this community.</p>}
      </section>
      <section>
        <h3 style={sideHead}>Members</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {d.members.map((m) => <Link key={m.id} to={`${base}/people/${m.id}`} title={m.displayName}><MemberAvatar card={m} size={38} /></Link>)}
        </div>
        {!d.members.length && <p style={{ color: C.muted, margin: 0 }}>No members yet. Be the first!</p>}
      </section>
    </>
  );
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <BackLink to={`${base}/communities`}>Communities</BackLink>
      <div style={{ display: "grid", gridTemplateColumns: narrow ? "1fr" : "minmax(0, 1fr) 300px", gap: 24, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 14, minWidth: 0 }}>
          {/* The community's picture, name and figures, and one button, like a profile. */}
          <header style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <CommunityBubble c={d} size={narrow ? 68 : 84} ring={d.myStatus === "active"} />
            <div style={{ flex: 1, minWidth: 180 }}>
              <h1 style={{ margin: 0, fontSize: narrow ? 21 : 24, lineHeight: 1.2 }}>{d.name}</h1>
              <div style={{ color: C.muted, fontSize: 13.5, marginTop: 2 }}>
                <strong style={{ color: C.ink }}>{d.memberCount}</strong> member{d.memberCount === 1 ? "" : "s"} · <strong style={{ color: C.ink }}>{d.postCount}</strong> post{d.postCount === 1 ? "" : "s"}{d.joinMode === "approval" ? " · joining needs a yes" : ""}{d.postingMode === "moderators" ? " · moderators post here" : ""}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                {d.myStatus === "active" ? <button type="button" style={btn("ghost", { padding: "7px 16px" })} onClick={leave}>Joined · Leave</button>
                  : d.myStatus === "pending" ? <span style={pill("waiting")}>Waiting for a yes</span>
                    : <button type="button" style={btn("gold", { padding: "7px 18px" })} onClick={() => join.mutate()} disabled={join.isPending}>{d.myStatus === "invited" ? "Accept invitation" : d.joinMode === "approval" ? "Ask to join" : "Join"}</button>}
                {narrow && <button type="button" style={btn("ghost", { padding: "7px 16px" })} aria-expanded={about} onClick={() => setAbout((v) => !v)}>{about ? "Hide about" : "About"}</button>}
              </div>
            </div>
          </header>
          {narrow && about && <div style={{ ...card, display: "grid", gap: 16 }}>{side}</div>}
          {d.canPost && me.status === "active" && (
            <button type="button" onClick={() => openCreate("post", { communityId: d.id, placeholder: `Share with ${d.name}…` })} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 14px 8px 8px", borderRadius: 999, border: `1px solid ${C.border}`, background: "#fff", cursor: "text", fontFamily: "inherit", textAlign: "left", width: "100%" }}>
              <MemberAvatar card={me.profile} size={34} />
              <span style={{ flex: 1, color: C.muted, fontSize: 15 }}>Share with {d.name}…</span>
            </button>
          )}
          {d.canSee ? (
            <>
              <select aria-label="Topic" value={category} onChange={(e) => setCategory(e.target.value)}
                style={{ justifySelf: "start", padding: "7px 12px", borderRadius: 999, border: `1px solid ${category ? C.navy : C.border}`, background: category ? C.navyTint : "#fff", color: category ? C.navy : C.inkSoft, fontFamily: "inherit", fontWeight: 800, fontSize: 13, minHeight: 36 }}>
                <option value="">All topics</option>
                {(me.catalogue?.categories || []).map((cat) => <option key={cat.key} value={cat.key}>{cat.label}</option>)}
              </select>
              {d.id && <PostList query={query} me={me} communities={mine.data || []} emptyText={d.myStatus === "active" ? "Start the conversation!" : "Join to post here."} />}
            </>
          ) : <Empty icon="shield" title="Members only">Ask to join to see what members share here.</Empty>}
        </div>
        {!narrow && <aside style={{ display: "grid", gap: 22, position: "sticky", top: 12 }}>{side}</aside>}
      </div>
    </div>
  );
}

const sideHead = { margin: "0 0 6px", fontSize: 13.5, fontWeight: 900, color: C.muted };
