import { useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { FiFlag, FiVolume2, FiChevronRight, FiPlus, FiImage } from "react-icons/fi";
import { announcementsApi } from "../../announcements/services/announcementsApi";
import { connectApi } from "../services/connectApi";
import { CONNECT_BASE, C, FONT, card, btn, pill, iconBtn, Empty, ErrorBox, Loading, MemberAvatar, ScrollRow, Segmented, CountDot, BackLink, CommunityBubble, errorOf, useNarrow } from "../components/kit";
import { PostCard, Comments } from "../components/posts";

const base = CONNECT_BASE;

export const useMyCommunities = (enabled = true) => useQuery({ queryKey: ["connect", "communities", "mine"], queryFn: () => connectApi.communities({ mine: 1 }), enabled });

export const labelOf = (me, key) => me.catalogue?.interests?.find((i) => i.key === key)?.label || key;

export function CommunityTile({ c }) {
  const qc = useQueryClient();
  const join = useMutation({
    mutationFn: () => connectApi.join(c.id),
    onSuccess: (r) => { toast.success(r.myStatus === "pending" ? "Asked to join. A moderator will say yes soon." : `You joined ${c.name}!`); qc.invalidateQueries({ queryKey: ["connect", "communities"] }); },
    onError: (err) => toast.error(errorOf(err)),
  });
  // One row per community (4 Dec 2026): its picture, name, members and one button.
  return (
    <div style={{ ...card, padding: 12, display: "flex", gap: 12, alignItems: "center" }}>
      <Link to={`${base}/communities/${c.slug}`} style={{ display: "flex", gap: 12, alignItems: "center", textDecoration: "none", color: C.ink, flex: 1, minWidth: 0 }}>
        <CommunityBubble c={c} size={44} ring={c.myStatus === "active"} />
        <span style={{ minWidth: 0 }}>
          <strong style={{ display: "block", lineHeight: 1.25 }}>{c.name}</strong>
          <span style={{ fontSize: 12.5, color: C.muted, display: "-webkit-box", WebkitLineClamp: 1, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{c.memberCount} member{c.memberCount === 1 ? "" : "s"}{c.suggested ? " · for you" : ""}{c.description ? ` · ${c.description}` : ""}</span>
        </span>
      </Link>
      {c.myStatus === "active" ? <span style={{ fontSize: 12.5, fontWeight: 800, color: C.muted, flexShrink: 0 }}>Joined</span>
        : c.myStatus === "pending" ? <span style={pill("waiting", { flexShrink: 0 })}>Asked</span>
          : <button type="button" style={btn(c.myStatus === "invited" ? "gold" : "primary", { padding: "7px 14px", flexShrink: 0 })} disabled={join.isPending} onClick={() => join.mutate()}>{c.myStatus === "invited" ? "Accept" : c.joinMode === "approval" ? "Ask" : "Join"}</button>}
    </div>
  );
}

// ── The feed ─────────────────────────────────────────────────────────────────────────────────────
export function usePostPages(key, fetchPage, enabled = true) {
  return useInfiniteQuery({
    enabled,
    queryKey: ["connect", "posts", ...key],
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: null,
    getNextPageParam: (last) => (last.hasMore ? (last.nextCursor ? { cursor: last.nextCursor } : { page: (last.page || 1) + 1 }) : undefined),
  });
}

export function PostList({ query, me, communities, emptyText, emptyAction }) {
  if (query.isLoading) return <Loading />;
  if (query.error) return <ErrorBox error={query.error} onRetry={query.refetch} />;
  const pages = query.data.pages;
  const pinned = pages[0]?.pinned || [];
  const items = pages.flatMap((p) => p.items);
  if (!pinned.length && !items.length) return <Empty icon="edit-3" title="No posts here yet" action={emptyAction}>{emptyText}</Empty>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {[...pinned, ...items].map((p) => <PostCard key={p.id} post={p} me={me} base={base} communities={communities} />)}
      {query.hasNextPage && <button type="button" style={btn("ghost", { justifySelf: "center" })} onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>{query.isFetchingNextPage ? "Loading…" : "Show more"}</button>}
    </div>
  );
}

// Announcements from the Digifunzi team that reached this learner (26 Nov 2026), as one slim line on
// top of Home (4 Dec 2026): the newest live one, and how many more; it opens their Announcements.
function AnnouncementStrip() {
  const { data } = useQuery({ queryKey: ["announcements", "mine"], queryFn: announcementsApi.mine });
  const live = (data?.announcements || []).filter((a) => a.state === "live");
  if (!live.length) return null;
  const first = live.find((a) => !a.seen) || live[0];
  const unseen = live.filter((a) => !a.seen).length;
  return (
    <Link to={`/learner-portal/announcements/${first.id}`} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 14px", borderRadius: 14, background: C.navyTint, color: C.navy, textDecoration: "none", minWidth: 0 }}>
      <FiVolume2 size={18} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontSize: 14 }}>
        <strong>From the Digifunzi team:</strong> {first.title}
      </span>
      {unseen > 0 && <CountDot n={unseen} />}
      <FiChevronRight style={{ flexShrink: 0 }} />
    </Link>
  );
}

const FEED_VIEWS = [{ key: "feed:new", label: "Newest" }, { key: "feed:top", label: "Popular" }, { key: "mine:new", label: "Mine" }];

// Home (4 Dec 2026): my communities as a row of circles, one line to share, then the posts. Topics
// and the order are folded into one small row; the side column only shows on a wide screen.
export function FeedPage() {
  const { me, openCreate } = useOutletContext();
  const wide = !useNarrow(1100);
  const [category, setCategory] = useState("");
  const [view, setView] = useState("feed:new");
  const [scope, sort] = view.split(":");
  const mine = useMyCommunities();
  const query = usePostPages([scope, category, sort], (param) => connectApi.posts({ scope, category, sort, ...(param || {}) }));
  const writing = me.status === "active";
  const cats = me.catalogue?.categories || [];
  return (
    <div style={{ display: "grid", gridTemplateColumns: wide ? "minmax(0, 1fr) 320px" : "100%", gap: 24, alignItems: "start" }}>
      <div style={{ display: "grid", gap: 14, minWidth: 0 }}>
        <CommunityCircles communities={mine.data || []} loading={mine.isLoading} />
        <AnnouncementStrip />
        {writing && (
          <button type="button" onClick={() => openCreate("post")} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 8px 8px 10px", borderRadius: 999, border: `1px solid ${C.border}`, background: "#fff", cursor: "text", fontFamily: FONT, textAlign: "left", width: "100%" }}>
            <MemberAvatar card={me.profile} size={36} />
            <span style={{ flex: 1, color: C.muted, fontSize: 15 }}>Share something, {me.profile.displayName.split(" ")[0]}…</span>
            <span style={iconBtn({ color: C.navy, background: C.navyTint, width: 36, height: 36 })}><FiImage size={18} /></span>
          </button>
        )}
        <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
          <Segmented label="Show" options={FEED_VIEWS} value={view} onChange={setView} />
          <select aria-label="Topic" value={category} onChange={(e) => setCategory(e.target.value)}
            style={{ padding: "7px 12px", borderRadius: 999, border: `1px solid ${category ? C.navy : C.border}`, background: category ? C.navyTint : "#fff", color: category ? C.navy : C.inkSoft, fontFamily: FONT, fontWeight: 800, fontSize: 13, minHeight: 36, minWidth: 0, width: 128, flexShrink: 1 }}>
            <option value="">All topics</option>
            {cats.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
        <PostList query={query} me={me} communities={mine.data || []}
          emptyText={scope === "mine" ? "Your posts show here." : "Be the first to share something!"}
          emptyAction={writing && <button type="button" style={btn("primary")} onClick={() => openCreate("post")}>Write a post</button>} />
      </div>
      {wide && <FeedSide me={me} />}
    </div>
  );
}

// The row of round community pictures along the top of Home, like stories in a photo app: Find
// first, then the ones I've joined.
function CommunityCircles({ communities, loading }) {
  if (loading) return null;
  const item = { display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 5, width: 76, flexShrink: 0, textDecoration: "none", color: C.ink, fontSize: 12, fontWeight: 700, textAlign: "center" };
  const name = { width: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
  return (
    <ScrollRow aria-label="My communities" style={{ gap: 6, paddingBottom: 2 }}>
      <Link to={`${base}/communities?all=1`} style={item}>
        <span style={{ width: 64, height: 64, borderRadius: "50%", border: `2px dashed ${C.navyBorder}`, color: C.navy, display: "inline-flex", alignItems: "center", justifyContent: "center", background: C.canvas }}><FiPlus size={24} /></span>
        <span style={name}>Discover</span>
      </Link>
      {communities.map((c) => (
        <Link key={c.id} to={`${base}/communities/${c.slug}`} style={item} title={c.name}>
          <CommunityBubble c={c} size={56} />
          <span style={name}>{c.name}</span>
        </Link>
      ))}
    </ScrollRow>
  );
}

// Beside the feed on a wide screen: me, open challenges and people with my interests.
function FeedSide({ me }) {
  const challenges = useQuery({ queryKey: ["connect", "challenges", "current"], queryFn: () => connectApi.challenges("current") });
  const people = useQuery({ queryKey: ["connect", "people", "discover"], queryFn: () => connectApi.people({}) });
  const row = { display: "flex", gap: 10, alignItems: "center", padding: "7px 0", textDecoration: "none", color: C.ink };
  const head = { display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 0 4px", fontSize: 13.5, fontWeight: 900, color: C.muted };
  return (
    <aside style={{ display: "grid", gap: 22, position: "sticky", top: 12, paddingTop: 4 }}>
      <Link to={`${base}/profile`} style={{ ...row, padding: 0 }}>
        <MemberAvatar card={me.profile} size={48} />
        <span style={{ minWidth: 0 }}><strong style={{ display: "block" }}>{me.profile.displayName}</strong><span style={{ fontSize: 12.5, color: C.muted }}>See my profile</span></span>
      </Link>
      <section>
        <div style={head}>Open challenges <Link to={`${base}/challenges`} style={{ fontSize: 13, color: C.mid, fontWeight: 800, textDecoration: "none" }}>See all</Link></div>
        {(challenges.data || []).slice(0, 3).map((c) => (
          <Link key={c.id} to={`${base}/challenges/${c.id}`} style={row}>
            <span style={{ width: 36, height: 36, borderRadius: 12, background: C.goldTint, color: C.goldText, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><FiFlag size={17} /></span>
            <span style={{ minWidth: 0 }}><strong style={{ display: "block", fontSize: 14 }}>{c.title}</strong><span style={{ fontSize: 12.5, color: C.muted }}>{c.endsOn ? `Until ${c.endsOn}` : "Open now"}{c.myEntry ? " · you're in" : ""}</span></span>
          </Link>
        ))}
        {challenges.data && !challenges.data.length && <p style={{ margin: 0, color: C.muted, fontSize: 13.5 }}>No challenges right now.</p>}
      </section>
      <section>
        <div style={head}>People like you <Link to={`${base}/people`} style={{ fontSize: 13, color: C.mid, fontWeight: 800, textDecoration: "none" }}>See all</Link></div>
        {(people.data?.items || []).slice(0, 5).map((p) => (
          <Link key={p.id} to={`${base}/people/${p.id}`} style={row}>
            <MemberAvatar card={p} size={36} />
            <span style={{ minWidth: 0 }}><strong style={{ display: "block", fontSize: 14 }}>{p.displayName}</strong><span style={{ fontSize: 12.5, color: C.muted }}>{p.shared.length ? `Also into ${p.shared.map((k) => labelOf(me, k)).slice(0, 2).join(", ")}` : "On Connect"}</span></span>
          </Link>
        ))}
        {people.data && !people.data.items.length && <p style={{ margin: 0, color: C.muted, fontSize: 13.5 }}>When more learners join, they'll show up here.</p>}
      </section>
    </aside>
  );
}

export function PostPage() {
  const { me } = useOutletContext();
  const { postId } = useParams();
  const navigate = useNavigate();
  const mine = useMyCommunities();
  const wide = !useNarrow(1100);
  const q = useQuery({ queryKey: ["connect", "post", postId], queryFn: () => connectApi.post(postId) });
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <BackLink onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(base))} />
      {q.isLoading ? <Loading rows={1} /> : q.error ? <ErrorBox error={q.error} /> : (
        // On a wide screen the post and its comments sit side by side.
        <div style={{ display: "grid", gridTemplateColumns: wide ? "minmax(0, 1.3fr) minmax(0, 1fr)" : "100%", gap: 16, alignItems: "start" }}>
          <PostCard post={q.data} me={me} base={base} communities={mine.data || []} showCommentsLink={false} />
          <div style={{ marginTop: wide ? -12 : 0 }}><Comments post={q.data} me={me} base={base} /></div>
        </div>
      )}
    </div>
  );
}
