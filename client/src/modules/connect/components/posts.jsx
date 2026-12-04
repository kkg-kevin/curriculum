import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { FiThumbsUp, FiHeart, FiStar, FiZap, FiAward, FiMessageCircle, FiRepeat, FiLink, FiClock, FiMapPin, FiCornerDownRight, FiExternalLink, FiTool } from "react-icons/fi";
import { askConfirm, askText } from "../../../components/ui/AskDialog";
import { connectApi, mediaUrl } from "../services/connectApi";
import { C, FONT, card, btn, pill, input, label, iconBtn, MemberAvatar, Name, FileGallery, FilePickerButton, ReportDialog, MoreMenu, PlainText, Modal, timeAgo, errorOf } from "./kit";

export const REACTION_LOOK = {
  like: { Icon: FiThumbsUp, label: "Like" },
  love: { Icon: FiHeart, label: "Love it" },
  wow: { Icon: FiStar, label: "Wow" },
  idea: { Icon: FiZap, label: "Great idea" },
  clap: { Icon: FiAward, label: "Well done" },
};

const invalidatePosts = (qc) => {
  qc.invalidateQueries({ queryKey: ["connect", "posts"] });
  qc.invalidateQueries({ queryKey: ["connect", "post"] });
  qc.invalidateQueries({ queryKey: ["connect", "admin"] });
};

// ── Writing a post ───────────────────────────────────────────────────────────────────────────────
export function Composer({ me, communityId = null, communities = [], onPosted, placeholder }) {
  const qc = useQueryClient();
  const isLearner = me.kind === "learner";
  const cats = (me.catalogue?.categories || []).filter((c) => !c.staffOnly || !isLearner);
  const [body, setBody] = useState("");
  const [category, setCategory] = useState(isLearner ? "general" : "announcement");
  const [files, setFiles] = useState([]);
  const [link, setLink] = useState("");
  const [showLink, setShowLink] = useState(false);
  const [where, setWhere] = useState(communityId || "");
  const [attach, setAttach] = useState(null); // { projectId } | { achievement }
  const [picker, setPicker] = useState(null);
  const projects = useQuery({ queryKey: ["connect", "projects", "mine"], queryFn: () => connectApi.projects({ view: "mine" }), enabled: isLearner && picker === "project" });
  const achievements = useQuery({ queryKey: ["connect", "achievements"], queryFn: connectApi.achievements, enabled: isLearner && picker === "achievement" });

  const send = useMutation({
    mutationFn: () => connectApi.createPost({
      body, category, communityId: where || null, fileIds: files.map((f) => f.id), link: showLink && link ? link : undefined,
      projectId: attach?.projectId || undefined, achievement: attach?.achievement || undefined,
    }),
    onSuccess: (post) => {
      setBody(""); setFiles([]); setLink(""); setShowLink(false); setAttach(null);
      toast.success(post.status === "pending" ? "Sent! A teacher will check it before others see it." : "Posted!");
      invalidatePosts(qc);
      qc.invalidateQueries({ queryKey: ["connect", "me"] });
      onPosted?.(post);
    },
    onError: (err) => toast.error(errorOf(err, "Couldn't post that")),
  });
  const canSend = (body.trim() || files.length || attach) && !send.isPending;

  // Laid out for the Create pop-up (4 Dec 2026): who it's for, the words, the topic, then a row of
  // small tools and Post. Nothing here is on the page until someone chooses to share.
  const whereSelect = !communityId && communities.length > 0;
  return (
    <div style={{ display: "grid", gap: 12, fontFamily: FONT }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        {isLearner && <MemberAvatar card={me.profile} size={40} />}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 800 }}>{isLearner ? me.profile.displayName : "Digifunzi team"}</div>
          {whereSelect ? (
            <select aria-label="Where to post" value={where} onChange={(e) => setWhere(e.target.value)} style={{ border: 0, background: C.track, borderRadius: 999, padding: "3px 10px", fontFamily: FONT, fontWeight: 700, fontSize: 12.5, color: C.inkSoft, maxWidth: "100%" }}>
              <option value="">Everyone on Connect</option>
              {communities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          ) : <div style={{ fontSize: 12.5, color: C.muted }}>{communityId ? "Posting in this community" : "Everyone on Connect"}</div>}
        </div>
      </div>
      <textarea aria-label="Write a post" rows={5} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} autoFocus
        placeholder={placeholder || (isLearner ? "Share something you made, ask a question, or post an idea…" : "Write an announcement…")}
        style={{ ...input, resize: "vertical", minHeight: 110, border: 0, background: C.canvas, fontSize: 15.5, padding: 14 }} />
      <FileGallery files={files} compact onRemove={(id) => setFiles((fs) => fs.filter((f) => f.id !== id))} />
      {attach?.label && (
        <div style={{ ...pill("info"), padding: "6px 10px", fontSize: 13, justifySelf: "start" }}>
          {attach.projectId ? <FiTool /> : <FiAward />} {attach.label}
          <button type="button" onClick={() => setAttach(null)} style={{ ...btn("link"), padding: 0, marginLeft: 6 }} aria-label="Remove">×</button>
        </div>
      )}
      {showLink && <input aria-label="Link" placeholder="A link to Scratch, GitHub, YouTube…" value={link} onChange={(e) => setLink(e.target.value)} style={input} />}
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 800, color: C.muted, marginBottom: 6 }}>What's it about?</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {cats.map((c) => (
            <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => setCategory(c.key)} style={{ ...pill(category === c.key ? "strong" : "neutral"), cursor: "pointer", padding: "6px 12px", fontSize: 12.5 }}>{c.label}</button>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 2, alignItems: "center", borderTop: `1px solid ${C.line}`, paddingTop: 8 }}>
        <FilePickerButton iconOnly current={files.length} onUploaded={(f) => setFiles((fs) => [...fs, f])} label="Add a picture or file" />
        <button type="button" aria-label="Add a link" title="Add a link" aria-pressed={showLink} style={iconBtn({ color: showLink ? C.navy : C.inkSoft })} onClick={() => setShowLink((v) => !v)}><FiLink size={20} /></button>
        {isLearner && <button type="button" aria-label="Share a project" title="Share a project" style={iconBtn()} onClick={() => setPicker("project")}><FiTool size={20} /></button>}
        {isLearner && <button type="button" aria-label="Share an achievement" title="Share an achievement" style={iconBtn()} onClick={() => setPicker("achievement")}><FiAward size={20} /></button>}
        <span style={{ flex: 1 }} />
        <button type="button" style={btn("primary", { opacity: canSend ? 1 : 0.5, padding: "9px 22px" })} disabled={!canSend} onClick={() => send.mutate()}>{send.isPending ? "Posting…" : "Post"}</button>
      </div>
      {isLearner && <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Keep it kind and keep it private. No phone numbers, emails or where you live.</p>}

      <Modal open={picker === "project"} title="Share a project" onClose={() => setPicker(null)}>
        {projects.isLoading ? "Loading…" : (projects.data?.items || []).filter((p) => p.visibility === "community" && p.myStatus === "active" && p.moderation === "visible").map((p) => (
          <button key={p.id} type="button" style={{ ...btn("ghost"), width: "100%", justifyContent: "flex-start", marginBottom: 6 }} onClick={() => { setAttach({ projectId: p.id, label: p.title }); setCategory("projects"); setPicker(null); }}>
            <FiTool /> {p.title}
          </button>
        ))}
        {projects.data && !(projects.data.items || []).some((p) => p.visibility === "community" && p.myStatus === "active") && <p style={{ color: C.muted }}>Projects you're on that the community can see show here.</p>}
      </Modal>
      <Modal open={picker === "achievement"} title="Share an achievement" onClose={() => setPicker(null)}>
        {achievements.isLoading ? "Loading…" : (achievements.data || []).map((a) => (
          <button key={`${a.kind}:${a.id}`} type="button" style={{ ...btn("ghost"), width: "100%", justifyContent: "flex-start", marginBottom: 6, whiteSpace: "normal", textAlign: "left" }}
            onClick={() => { setAttach({ achievement: { kind: a.kind, id: a.id }, label: a.label }); setCategory("achievements"); setPicker(null); }}>
            <FiAward /> <span><strong>{a.label}</strong>{a.detail ? <span style={{ color: C.muted }}> · {a.detail}</span> : null}</span>
          </button>
        ))}
        {achievements.data && !achievements.data.length && <p style={{ color: C.muted }}>Badges and certificates you earn show here, then you can share them.</p>}
      </Modal>
    </div>
  );
}

// ── One post ─────────────────────────────────────────────────────────────────────────────────────
export function PostCard({ post, me, base, communities = [], showCommentsLink = true }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [reporting, setReporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(post.body);
  const [sharing, setSharing] = useState(false);
  const isLearner = me.kind === "learner";
  const personLink = base && post.author?.id && post.author.kind === "learner" ? () => navigate(`${base}/people/${post.author.id}`) : undefined;

  const react = useMutation({
    mutationFn: (kind) => connectApi.react(post.id, kind),
    onSuccess: () => invalidatePosts(qc),
    onError: (err) => toast.error(errorOf(err)),
  });
  const save = useMutation({
    mutationFn: () => connectApi.updatePost(post.id, { body: draft }),
    onSuccess: () => { setEditing(false); invalidatePosts(qc); },
    onError: (err) => toast.error(errorOf(err, "Couldn't save")),
  });
  const del = async () => {
    if (!(await askConfirm({ title: "Delete this post?", message: "It will be gone for good.", confirmLabel: "Delete", tone: "danger" }))) return;
    try { await connectApi.deletePost(post.id); toast.success("Deleted"); invalidatePosts(qc); if (!showCommentsLink) navigate(base ? `${base}/feed` : -1); } catch (err) { toast.error(errorOf(err)); }
  };
  const takeDown = async () => {
    const reason = await askText({ title: "Take this post down?", message: "The learner is told it was taken down. Say why (they'll see this).", label: "Reason", required: false, tone: "danger", confirmLabel: "Take down" });
    if (reason === null) return;
    try { await connectApi.removePost(post.id, reason); toast.success("Taken down"); invalidatePosts(qc); } catch (err) { toast.error(errorOf(err)); }
  };
  const pin = async (on) => { try { await connectApi.pin(post.id, on); invalidatePosts(qc); } catch (err) { toast.error(errorOf(err)); } };

  const category = me.catalogue?.categories?.find((c) => c.key === post.category);
  return (
    <article style={{ ...card, padding: "14px 16px 6px", borderColor: post.pinned || post.status !== "visible" ? C.goldBorder : C.line, background: post.status === "removed" ? C.greyTint : "#fff" }}>
      {/* One line for who, one for where and when (4 Dec 2026): no badges competing with the post. */}
      <header style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <MemberAvatar card={post.author} size={40} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}>
            <Name card={post.author} onClick={personLink} />
            {post.pinned && <span title="Pinned" style={{ color: C.goldText, display: "inline-flex", alignItems: "center", gap: 3, fontSize: 12, fontWeight: 800 }}><FiMapPin size={12} /> Pinned</span>}
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {post.community && base ? <Link to={`${base}/communities/${post.community.slug}`} style={{ color: C.inkSoft, fontWeight: 800, textDecoration: "none" }}>{post.community.name}</Link> : post.community ? post.community.name : null}
            {post.community ? " · " : ""}{timeAgo(post.createdAt)}{post.editedAt ? " · edited" : ""}{category ? ` · ${category.label}` : ""}
          </div>
        </div>
        <MoreMenu items={[
          post.canEdit && { label: "Edit", onClick: () => { setDraft(post.body); setEditing(true); } },
          post.canDelete && { label: "Delete", onClick: del, danger: true },
          !post.mine && isLearner && { label: "Report", onClick: () => setReporting(true) },
          post.canModerate && post.status === "visible" && { label: post.pinned ? "Unpin" : "Pin to the top", onClick: () => pin(!post.pinned) },
          post.canModerate && post.status !== "removed" && !post.mine && { label: "Take down", onClick: takeDown, danger: true },
        ]} />
      </header>

      {post.status === "pending" && <div style={{ ...pill("waiting"), margin: "10px 0 0", whiteSpace: "normal" }}><FiClock /> {post.reviewReason || "Waiting for a teacher to check it."}</div>}
      {post.status === "removed" && <div style={{ ...pill("danger"), margin: "10px 0 0", whiteSpace: "normal" }}>Taken down by a moderator{post.removedReason ? `: ${post.removedReason}` : ""}</div>}

      {editing ? (
        <div style={{ marginTop: 10 }}>
          <textarea rows={4} value={draft} maxLength={3000} onChange={(e) => setDraft(e.target.value)} style={input} aria-label="Edit post" />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button type="button" style={btn("primary")} onClick={() => save.mutate()} disabled={save.isPending}>Save</button>
            <button type="button" style={btn("ghost")} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : post.body ? <PlainText style={{ marginTop: 10, fontSize: 15 }}>{post.body}</PlainText> : null}

      {post.achievement && (
        <div style={{ marginTop: 10, padding: "12px 14px", borderRadius: 14, background: C.goldTint, border: `1px solid ${C.goldBorder}`, display: "flex", gap: 10, alignItems: "center" }}>
          <FiAward size={24} color={C.goldText} />
          <div><div style={{ fontWeight: 900, color: C.goldText }}>{post.achievement.label}</div>{post.achievement.detail && <div style={{ fontSize: 13, color: C.goldText }}>{post.achievement.detail}</div>}</div>
        </div>
      )}
      {post.project && <ProjectChip project={post.project} base={base} />}
      <FileGallery files={post.files} />
      {post.link && <a href={post.link} target="_blank" rel="noreferrer noopener" style={{ ...btn("soft"), marginTop: 8, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" }}><FiExternalLink /> {post.link.replace(/^https:\/\//, "").slice(0, 60)}</a>}
      {post.sharedPost && (
        <div style={{ marginTop: 10, border: `1.5px solid ${C.line}`, borderRadius: 14, padding: 12, background: C.canvas }}>
          {post.sharedPost.unavailable ? <span style={{ color: C.muted }}>This post isn't available any more.</span> : (
            <>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}><MemberAvatar card={post.sharedPost.author} size={28} /><Name card={post.sharedPost.author} /><span style={{ fontSize: 12, color: C.muted }}>{timeAgo(post.sharedPost.createdAt)}</span></div>
              {post.sharedPost.body && <PlainText style={{ marginTop: 6, fontSize: 14 }}>{post.sharedPost.body}</PlainText>}
              <FileGallery files={post.sharedPost.files} compact />
              {post.sharedPost.project && <ProjectChip project={post.sharedPost.project} base={base} />}
            </>
          )}
        </div>
      )}

      {post.status === "visible" && (
        <footer style={{ display: "flex", gap: 2, alignItems: "center", marginTop: 6, marginLeft: -8 }}>
          <ReactionButton post={post} onReact={(kind) => react.mutate(kind)} />
          {showCommentsLink && base ? (
            <Link to={`${base}/posts/${post.id}`} aria-label={`Comments (${post.commentCount || 0})`} style={{ ...iconBtn(), width: "auto", padding: "0 10px", gap: 6, borderRadius: 999, textDecoration: "none", fontWeight: 800, fontSize: 13.5 }}><FiMessageCircle size={20} />{post.commentCount > 0 ? post.commentCount : ""}</Link>
          ) : <span style={{ ...iconBtn(), width: "auto", padding: "0 10px", gap: 6, cursor: "default", fontWeight: 800, fontSize: 13.5 }}><FiMessageCircle size={20} />{post.commentCount > 0 ? post.commentCount : ""}</span>}
          {isLearner && <button type="button" aria-label="Share" title="Share" style={iconBtn()} onClick={() => setSharing(true)}><FiRepeat size={19} /></button>}
        </footer>
      )}
      <ReportDialog open={reporting} onClose={() => setReporting(false)} targetType="post" targetId={post.id} reasons={me.catalogue?.reportReasons || []} what="this post" />
      <ShareDialog open={sharing} onClose={() => setSharing(false)} post={post} communities={communities} />
    </article>
  );
}

// One reaction button (4 Dec 2026): a tap is a heart (or takes your reaction back); holding it on a
// phone, resting the mouse on it, or the up arrow on a keyboard opens the other four.
function ReactionButton({ post, onReact }) {
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const held = useRef(false);
  const box = useRef(null);
  const mine = post.myReaction;
  const look = REACTION_LOOK[mine] || REACTION_LOOK.love;
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const later = (fn, ms) => { clearTimeout(timer.current); timer.current = setTimeout(fn, ms); };
  const choose = (kind) => { setOpen(false); onReact(kind === mine ? null : kind); };
  const Icon = look.Icon;
  return (
    <div ref={box} style={{ position: "relative", display: "inline-flex" }}
      onMouseEnter={(e) => { if (e.nativeEvent?.pointerType !== "touch") later(() => setOpen(true), 500); }}
      onMouseLeave={() => later(() => setOpen(false), 250)}>
      <button type="button" aria-label={mine ? `${look.label} (tap to take it back)` : "Love it"} aria-pressed={!!mine} aria-haspopup="true" aria-expanded={open}
        title="Tap to react, hold for more"
        onPointerDown={(e) => { if (e.pointerType !== "mouse") { held.current = false; later(() => { held.current = true; setOpen(true); }, 450); } }}
        onPointerUp={() => clearTimeout(timer.current)}
        onContextMenu={(e) => { e.preventDefault(); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); setOpen(true); } if (e.key === "Escape") setOpen(false); }}
        onClick={() => { if (held.current) { held.current = false; return; } choose(mine || "love"); }}
        style={{ ...iconBtn({ color: mine ? C.mid : C.inkSoft }), width: "auto", padding: "0 10px", gap: 6, borderRadius: 999, fontWeight: 800, fontSize: 13.5, fontFamily: FONT }}>
        <Icon size={20} fill={mine ? "currentColor" : "none"} />{post.reactionCount > 0 ? post.reactionCount : ""}
      </button>
      {open && (
        <div role="menu" aria-label="Choose a reaction" style={{ position: "absolute", bottom: "calc(100% + 4px)", left: 0, zIndex: 30, display: "flex", gap: 2, padding: 4, background: "#fff", borderRadius: 999, boxShadow: "0 8px 24px rgba(15,23,42,0.18)", border: `1px solid ${C.line}` }}>
          {Object.entries(REACTION_LOOK).map(([kind, { Icon: I, label: text }]) => (
            <button key={kind} type="button" role="menuitemradio" aria-checked={mine === kind} aria-label={text} title={text} onClick={() => choose(kind)}
              style={iconBtn({ color: mine === kind ? "#fff" : C.navy, background: mine === kind ? C.navy : "transparent" })}>
              <I size={19} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ProjectChip({ project, base }) {
  const inner = (
    <div style={{ marginTop: 10, display: "flex", gap: 12, alignItems: "center", padding: 10, borderRadius: 14, border: `1.5px solid ${C.skyBorder}`, background: C.skyTint }}>
      {project.cover ? <img src={mediaUrl(project.cover.url)} alt="" style={{ width: 54, height: 54, borderRadius: 10, objectFit: "cover" }} /> : <span style={{ width: 54, height: 54, borderRadius: 10, background: C.navy, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><FiTool size={22} /></span>}
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 900, color: C.navy }}>{project.title}</div>
        <div style={{ fontSize: 12.5, color: C.muted }}>Project · {project.status === "done" ? "Finished" : project.status}</div>
      </div>
    </div>
  );
  return base ? <Link to={`${base}/projects/${project.id}`} style={{ textDecoration: "none" }}>{inner}</Link> : inner;
}

function ShareDialog({ open, onClose, post, communities }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [where, setWhere] = useState("");
  const share = useMutation({
    mutationFn: () => connectApi.share(post.id, { body: text, communityId: where || null }),
    onSuccess: (p) => { toast.success(p.status === "pending" ? "Shared. A teacher will check it first." : "Shared!"); setText(""); onClose(); invalidatePosts(qc); },
    onError: (err) => toast.error(errorOf(err, "Couldn't share")),
  });
  return (
    <Modal open={open} title="Share this post" onClose={onClose}
      footer={<><button type="button" style={btn("ghost")} onClick={onClose}>Cancel</button><button type="button" style={btn("primary")} disabled={share.isPending} onClick={() => share.mutate()}>Share</button></>}>
      <label style={label} htmlFor="share-text">Say something (optional)</label>
      <textarea id="share-text" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} style={input} />
      {communities.length > 0 && (
        <>
          <label style={label} htmlFor="share-where">Where</label>
          <select id="share-where" value={where} onChange={(e) => setWhere(e.target.value)} style={input}>
            <option value="">Everyone (main feed)</option>
            {communities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </>
      )}
    </Modal>
  );
}

// ── Comments ─────────────────────────────────────────────────────────────────────────────────────
export function Comments({ post, me, base }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [reporting, setReporting] = useState(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["connect", "post", post.id] });
  const add = useMutation({
    mutationFn: ({ body, parentCommentId }) => connectApi.comment(post.id, { body, parentCommentId }),
    onSuccess: () => { setText(""); setReplyTo(null); refresh(); },
    onError: (err) => toast.error(errorOf(err, "Couldn't add that")),
  });
  const canWrite = post.status === "visible" && (me.kind === "learner" ? me.status === "active" : post.canModerate);
  const remove = async (c) => {
    const mine = c.mine;
    let reason = null;
    if (!mine) {
      reason = await askText({ title: "Take this comment down?", message: "The learner is told it was taken down.", label: "Reason (optional)", required: false, tone: "danger", confirmLabel: "Take down" });
      if (reason === null) return;
    } else if (!(await askConfirm({ title: "Delete your comment?", confirmLabel: "Delete", tone: "danger" }))) return;
    try { await connectApi.deleteComment(c.id, reason || undefined); refresh(); } catch (err) { toast.error(errorOf(err)); }
  };
  const edit = async (c) => {
    const body = await askText({ title: "Edit your comment", label: "Comment", required: true, placeholder: c.body });
    if (!body) return;
    try { await connectApi.editComment(c.id, body); refresh(); } catch (err) { toast.error(errorOf(err)); }
  };
  const row = (c, reply = false) => (
    <div key={c.id} style={{ display: "flex", gap: 10, marginLeft: reply ? 44 : 0, marginTop: 10 }}>
      {reply && <FiCornerDownRight color={C.faint} style={{ marginTop: 10 }} />}
      <MemberAvatar card={c.author} size={32} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ background: c.removed ? C.greyTint : C.canvas, borderRadius: 14, padding: "8px 12px" }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <Name card={c.author} onClick={base && c.author?.id ? () => navigate(`${base}/people/${c.author.id}`) : undefined} />
            <span style={{ fontSize: 12, color: C.muted }}>{timeAgo(c.createdAt)}{c.editedAt ? " · edited" : ""}</span>
            <span style={{ flex: 1 }} />
            <MoreMenu items={[
              c.mine && !c.removed && { label: "Edit", onClick: () => edit(c) },
              (c.mine || c.canModerate) && !c.removed && { label: c.mine ? "Delete" : "Take down", onClick: () => remove(c), danger: true },
              !c.mine && me.kind === "learner" && !c.removed && { label: "Report", onClick: () => setReporting(c.id) },
            ]} />
          </div>
          {c.removed ? <em style={{ color: C.muted, fontSize: 13.5 }}>{c.body ? `Taken down: ${c.body}` : "This comment was taken down."}</em> : <PlainText style={{ fontSize: 14.5 }}>{c.body}</PlainText>}
        </div>
        {!reply && canWrite && !c.removed && <button type="button" style={{ ...btn("link"), fontSize: 13 }} onClick={() => setReplyTo(c)}>Reply</button>}
      </div>
    </div>
  );
  return (
    <section style={{ ...card, marginTop: 12 }} aria-label="Comments">
      <h3 style={{ margin: 0, fontSize: 16, fontFamily: FONT }}>Comments</h3>
      {post.comments.length === 0 && <p style={{ color: C.muted, margin: "8px 0 0" }}>No comments yet{canWrite ? ". Be the first!" : "."}</p>}
      {post.comments.map((c) => (
        <div key={c.id}>{row(c)}{c.replies.map((r) => row(r, true))}</div>
      ))}
      {canWrite && (
        <div style={{ marginTop: 14 }}>
          {replyTo && <div style={{ fontSize: 13, color: C.muted, marginBottom: 4 }}>Replying to {replyTo.author?.displayName} <button type="button" style={btn("link")} onClick={() => setReplyTo(null)}>Cancel</button></div>}
          <div style={{ display: "flex", gap: 8 }}>
            <textarea aria-label="Write a comment" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write something kind and helpful…" style={{ ...input, flex: 1 }} />
            <button type="button" style={btn("primary", { alignSelf: "flex-end" })} disabled={!text.trim() || add.isPending} onClick={() => add.mutate({ body: text.trim(), parentCommentId: replyTo?.id })}>Send</button>
          </div>
        </div>
      )}
      <ReportDialog open={!!reporting} onClose={() => setReporting(null)} targetType="comment" targetId={reporting} reasons={me.catalogue?.reportReasons || []} what="this comment" />
    </section>
  );
}

