import { Link, useOutletContext } from "react-router-dom";
import { FiAlertCircle, FiAward, FiCalendar, FiCheckCircle, FiChevronRight, FiClipboard, FiCreditCard, FiFileText, FiKey, FiUserCheck } from "react-icons/fi";
import Avatar from "../../../components/ui/Avatar";
import { useAuth } from "../../../context/AuthContext";
import { T, cardStyle } from "../../learner-portal/components/profile/theme";
import { childColor } from "../components/childColors";
import { childPath } from "../parentPaths";
import { childLabels } from "../childNames";
import { JoinOnlineButton, isLive } from "../../timetable/components/OnlineClass";
import { formatDay, formatMoney, plural, relativeDay } from "../format";
import ParentSubscriptions from "../components/ParentSubscriptions";
import MentorFeedbackPrompt from "../../mentor-reviews/components/MentorFeedbackPrompt";
import { useQuery } from "@tanstack/react-query";
import { rankingsApi } from "../../rankings/services/rankingsApi";

// The parent's home (redesigned 4 Dec 2026): a greeting and one line on how things stand, what's
// coming up, what needs the parent (grouped, one row per kind), then each child at a glance. Same
// data as before (the family overview and class positions); every row opens the page it did.

const GOLD = { bg: "#FFF8EB", border: "#FDE3B0", text: "#9A5B00" };

const ordinalOf = (n) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

// The child's class position in one line (modules/rankings): their best place (exact in the top
// half of the class, a band below) or how close they are to getting one, with the score.
function PositionLine({ child, summary }) {
  if (!summary?.classes?.length) return null;
  const ranked = summary.classes.filter((c) => c.rank).sort((a, b) => a.rank / a.rankedCount - b.rank / b.rankedCount);
  const best = ranked[0] || summary.classes.find((c) => c.band) || [...summary.classes].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
  const place = best.rank ? `${ordinalOf(best.rank)} of ${best.rankedCount}` : best.band || (best.eligible ? "Places on their way" : "Getting on the board");
  const others = summary.classes.length - 1;
  return (
    <Link to={childPath(child.id, "/position")} className="ph-hover" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 14, background: best.rank === 1 ? "#FFF5E1" : "#F3F9FD", border: `1px solid ${best.rank === 1 ? "#FDD89A" : "#D6ECF8"}`, textDecoration: "none", color: T.ink }}>
      <span style={{ width: 36, height: 36, borderRadius: "50%", background: best.rank === 1 ? "#feb139" : best.rank ? "#38aae1" : "#fff", color: best.rank === 1 ? "#25476a" : best.rank ? "#fff" : T.accent, display: "grid", placeItems: "center", fontWeight: 900, fontSize: 13, flexShrink: 0, border: best.rank ? 0 : `1.5px solid ${T.border}` }}>
        {best.rank ? ordinalOf(best.rank) : <FiAward size={15} />}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 11, fontWeight: 800, color: T.inkFaint, textTransform: "uppercase", letterSpacing: "0.05em" }}>Class position</span>
        <span style={{ display: "block", fontSize: 14, fontWeight: 800 }}>
          {place} in {best.className}
          {best.movement > 0 ? <span style={{ color: "#2e7db5" }}> · up {best.movement}</span> : null}
          {others > 0 ? <span style={{ color: T.inkMuted, fontWeight: 600 }}> · +{others} more</span> : null}
        </span>
      </span>
      {best.score != null && (
        <span style={{ textAlign: "right", flexShrink: 0 }}>
          <span style={{ display: "block", fontSize: 17, fontWeight: 900, color: T.accent, lineHeight: 1 }}>{Math.round(best.score)}</span>
          <span style={{ display: "block", fontSize: 11, fontWeight: 700, color: T.inkMuted }}>{best.level || "score"}</span>
        </span>
      )}
      <FiChevronRight color={T.inkFaint} />
    </Link>
  );
}

// What needs the parent, one row per kind with the children it's about (each opens their page).
function toDoGroups(children, billing, labels) {
  const groups = [];
  const overdue = children.filter((c) => c.work.overdueCount > 0);
  if (overdue.length) {
    const pieces = overdue.reduce((n, c) => n + c.work.overdueCount, 0);
    groups.push({
      key: "overdue", icon: FiClipboard,
      text: overdue.length === 1 ? `${labels.get(overdue[0].id)} has ${plural(pieces, "piece")} of work past the due date` : `${plural(pieces, "piece")} of work past the due date`,
      who: overdue.map((c) => ({ child: c, to: childPath(c.id), note: overdue.length > 1 ? `${c.work.overdueCount}` : null })),
    });
  }
  const tests = children.filter((c) => c.diagnosticsWaiting.length > 0);
  if (tests.length) {
    groups.push({
      key: "tests", icon: FiAlertCircle,
      text: tests.length === 1 ? `${labels.get(tests[0].id)} hasn't taken their placement test yet. They do it on their own login` : `${plural(tests.length, "child", "children")} haven't taken their placement test yet. They do it on their own login`,
      who: tests.map((c) => ({ child: c, to: childPath(c.id, "/login") })),
    });
  }
  const noLogin = children.filter((c) => !c.hasOwnLogin);
  if (noLogin.length) {
    groups.push({
      key: "login", icon: FiKey,
      text: noLogin.length === 1 ? `${labels.get(noLogin[0].id)} needs a login of their own to do their work` : `${plural(noLogin.length, "child", "children")} need a login of their own to do their work`,
      who: noLogin.map((c) => ({ child: c, to: childPath(c.id, "/login") })),
      action: noLogin.length === 1 ? { label: "Set it up", to: childPath(noLogin[0].id, "/login") } : null,
    });
  }
  if (billing?.next) {
    groups.push({
      key: "pay", icon: FiCreditCard, pay: true,
      text: `${formatMoney(billing.amountDue, billing.currency)} to pay${billing.openCount > 1 ? ` on ${plural(billing.openCount, "invoice")}` : ""}${billing.next.dueAt ? ` · next due ${formatDay(String(billing.next.dueAt).slice(0, 10))}` : ""}`,
      who: [],
      action: { label: "Pay now", to: `/parent/invoices/${billing.next.id}` },
      more: billing.openCount > 1 ? { label: "All invoices", to: "/parent/invoices" } : null,
    });
  }
  return groups;
}

function ToDoRow({ group, labels }) {
  const Icon = group.icon;
  const single = group.who.length === 1 && !group.action ? group.who[0].to : null;
  const body = (
    <>
      <span style={{ width: 34, height: 34, borderRadius: 10, background: GOLD.bg, color: GOLD.text, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={16} /></span>
      <span style={{ flex: "1 1 220px", minWidth: 0, fontSize: 14, fontWeight: 600, color: T.ink, lineHeight: 1.45 }}>{group.text}</span>
    </>
  );
  if (single) {
    return (
      <Link to={single} className="ph-row" style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", textDecoration: "none" }}>
        {body}
        <Avatar firstName={group.who[0].child.firstName} lastName={group.who[0].child.lastName} photo={group.who[0].child.photo} size={28} />
        <FiChevronRight color={T.inkFaint} style={{ flexShrink: 0 }} />
      </Link>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", flexWrap: "wrap" }}>
      {body}
      <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {group.who.length > 1 && group.who.map((w) => (
          <Link key={w.child.id} to={w.to} className="ph-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px 4px 4px", minHeight: 34, borderRadius: 999, border: `1px solid ${T.border}`, background: "#fff", textDecoration: "none", color: T.ink, fontSize: 13, fontWeight: 700 }}>
            <Avatar firstName={w.child.firstName} lastName={w.child.lastName} photo={w.child.photo} size={24} />
            {labels.get(w.child.id)}{w.note ? <span style={{ color: GOLD.text }}>· {w.note}</span> : null}
          </Link>
        ))}
        {group.more && <Link to={group.more.to} style={{ fontSize: 13, fontWeight: 700, color: T.accentMid, textDecoration: "none", padding: "8px 6px" }}>{group.more.label}</Link>}
        {group.action && (
          <Link to={group.action.to} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 16px", minHeight: 38, borderRadius: 10, background: group.pay ? "#feb139" : T.accent, color: group.pay ? "#25476a" : "#fff", fontSize: 13.5, fontWeight: 800, textDecoration: "none" }}>
            {group.action.label} <FiChevronRight />
          </Link>
        )}
      </span>
    </div>
  );
}

// One child's next session: the "Coming up" strip.
function NextSessionCard({ child, label, index }) {
  const s = child.nextSession;
  return (
    <div style={{ ...cardStyle({ padding: "14px 16px" }), display: "flex", gap: 12, alignItems: "flex-start", minWidth: 0 }}>
      <Avatar firstName={child.firstName} lastName={child.lastName} photo={child.photo} size={38} borderColor={childColor(index)} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: T.inkFaint, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</div>
        <div style={{ fontSize: 14.5, fontWeight: 800, color: T.ink, marginTop: 2 }}>
          {relativeDay(s.date)}{s.startTime ? `, ${s.startTime.slice(0, 5)}` : ""}
        </div>
        <div style={{ fontSize: 13, color: T.inkMuted, marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {[s.courseName, s.sessionTitle].filter(Boolean).join(" · ") || "Class session"}
        </div>
        {s.meetingLink && <div style={{ marginTop: 8 }}><JoinOnlineButton href={s.meetingLink} live={isLive(s)} size="sm" label="Join online class" /></div>}
      </div>
    </div>
  );
}

// A signal on a child's card: plain unless it needs a look (then gold, never red).
function Signal({ icon: Icon, label, value, warn = false }) {
  return (
    <div style={{ display: "flex", gap: 9, alignItems: "flex-start", minWidth: 0, padding: "9px 10px", borderRadius: 12, background: warn ? GOLD.bg : "#F8FAFC", border: `1px solid ${warn ? GOLD.border : "#EEF2F6"}` }}>
      <Icon size={15} color={warn ? GOLD.text : T.accentMid} style={{ marginTop: 2, flexShrink: 0 }} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: warn ? GOLD.text : T.inkFaint, textTransform: "uppercase", letterSpacing: "0.04em" }}>{label}</div>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.ink, marginTop: 1 }}>{value}</div>
      </div>
    </div>
  );
}

function ChildCard({ child, index, label, ranking }) {
  const color = childColor(index);
  const hub = child.hubs[0];
  const result = child.work.results[0];
  const signals = [
    <Signal key="work" icon={FiClipboard} label="Work"
      warn={child.work.overdueCount > 0}
      value={child.work.dueCount === 0 ? "All done" : `${child.work.dueCount} to do${child.work.overdueCount ? ` · ${child.work.overdueCount} overdue` : ""}`} />,
  ];
  if (child.attendance) signals.push(<Signal key="att" icon={FiUserCheck} label="Attendance" warn={child.attendance.percent < 75} value={`${child.attendance.percent}% · 30 days`} />);
  if (child.latestReport) signals.push(<Signal key="report" icon={FiFileText} label="Newest report" value={`${child.latestReport.courseName || "Report"}${child.latestReport.final ? " (final)" : ""} · ${formatDay(String(child.latestReport.publishedAt || "").slice(0, 10))}`} />);
  if (result && signals.length < 3) signals.push(<Signal key="result" icon={FiCheckCircle} label="Latest result" value={`${result.name}${result.percent != null ? ` · ${result.percent}%` : ""}`} />);
  return (
    <div style={{ ...cardStyle({ padding: 0, overflow: "hidden" }), display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12, flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Avatar firstName={child.firstName} lastName={child.lastName} photo={child.photo} size={50} borderColor={color} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: T.ink }}>{label}</h3>
            <p style={{ margin: "2px 0 0", fontSize: 12.5, color: T.inkMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {hub ? `${hub.name}${hub.className ? ` · ${hub.className}` : ""}` : "Not at a learning hub yet"}
              {child.hubs.length > 1 ? ` · +${child.hubs.length - 1} more` : ""}
            </p>
          </div>
          {child.certificateCount > 0 && (
            <span title={plural(child.certificateCount, "certificate")} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 9px", borderRadius: 999, background: "#FFF5E1", color: "#9A5B00", fontSize: 12, fontWeight: 800, flexShrink: 0 }}>
              <FiAward size={13} /> {child.certificateCount}
            </span>
          )}
        </div>

        <PositionLine child={child} summary={ranking} />

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>{signals}</div>

        <Link to={childPath(child.id)} style={{ marginTop: "auto", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "10px 16px", minHeight: 42, borderRadius: 11, background: T.accent, color: "#fff", fontSize: 13.5, fontWeight: 800, textDecoration: "none" }}>
          See how {child.firstName} is doing <FiChevronRight />
        </Link>
      </div>
    </div>
  );
}

const greetingFor = (date) => {
  const h = date.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

export default function ParentHomePage() {
  const { user } = useAuth();
  const { overview, children, overviewLoading } = useOutletContext();
  const { data: rankings = [] } = useQuery({ queryKey: ["parent", "rankings"], queryFn: rankingsApi.family, staleTime: 60 * 1000 });
  const rankingOf = (id) => rankings.find((r) => r.learnerId === id);

  if (overviewLoading) {
    return <div style={{ padding: "60px 20px", textAlign: "center", color: T.inkFaint, fontSize: 14, fontFamily: "Inter, sans-serif" }}>Loading your family…</div>;
  }

  const labels = childLabels(children);
  const billing = overview?.billing;
  const parentFirstName = (overview?.parent?.name || user?.name || "").trim().split(/\s+/)[0];
  const groups = toDoGroups(children, billing, labels);
  const coming = children.map((c, index) => ({ c, index })).filter(({ c }) => c.nextSession)
    .sort((a, b) => `${a.c.nextSession.date} ${a.c.nextSession.startTime || ""}`.localeCompare(`${b.c.nextSession.date} ${b.c.nextSession.startTime || ""}`));
  const now = new Date();
  const summary = groups.length
    ? `${plural(groups.length, "thing")} ${groups.length === 1 ? "needs" : "need"} you${billing?.openCount ? ` · ${formatMoney(billing.amountDue, billing.currency)} to pay` : ""}.`
    : "All good. Nothing needs you right now.";

  return (
    <div style={{ fontFamily: "Inter, sans-serif", display: "flex", flexDirection: "column", gap: 20 }}>
      <style>{`
        .ph-row:hover, .ph-hover:hover { background: #F8FAFC !important; }
        .ph-chip:hover { border-color: ${T.accentMid} !important; }
        .ph-row:focus-visible, .ph-chip:focus-visible, .ph-hover:focus-visible { outline: 2px solid #2e7db5; outline-offset: 2px; }
        .ph-todo > * + * { border-top: 1px solid #EEF2F6; }
      `}</style>

      <div style={{ background: `linear-gradient(135deg, ${T.accentDeep} 0%, ${T.accent} 45%, ${T.accentMid} 100%)`, borderRadius: 20, padding: "24px 28px", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", top: -50, right: -30, width: 200, height: 200, borderRadius: "50%", backgroundColor: "rgba(255,255,255,0.05)", pointerEvents: "none" }} />
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "rgba(255,255,255,0.7)" }}>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</div>
        <h1 style={{ margin: "4px 0 4px", fontSize: 25, fontWeight: 900, color: "#fff", letterSpacing: "-0.4px" }}>
          {greetingFor(now)}{parentFirstName ? `, ${parentFirstName}` : ""}
        </h1>
        <p style={{ margin: 0, fontSize: 14, color: "rgba(255,255,255,0.85)" }}>{summary}</p>
      </div>

      {groups.length > 0 && (
        <section aria-labelledby="ph-todo" style={{ ...cardStyle({ padding: 0, overflow: "hidden" }) }}>
          <h2 id="ph-todo" style={{ margin: 0, padding: "14px 16px 4px", fontSize: 15, fontWeight: 800, color: T.ink }}>To do</h2>
          <div className="ph-todo">{groups.map((g) => <ToDoRow key={g.key} group={g} labels={labels} />)}</div>
        </section>
      )}

      {coming.length > 0 && (
        <section aria-labelledby="ph-coming" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
            <h2 id="ph-coming" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>Coming up</h2>
            <Link to="/parent/timetable" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, fontWeight: 700, color: T.accentMid, textDecoration: "none" }}><FiCalendar size={14} /> Family calendar</Link>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))", gap: 12 }}>
            {coming.map(({ c, index }) => <NextSessionCard key={c.id} child={c} index={index} label={labels.get(c.id)} />)}
          </div>
        </section>
      )}

      <MentorFeedbackPrompt />

      <ParentSubscriptions />

      <section aria-labelledby="ph-children" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 id="ph-children" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>{children.length === 1 ? "Your child" : "Your children"}</h2>
        {children.length === 0 ? (
          <div style={{ ...cardStyle({ padding: "40px 24px", textAlign: "center" }) }}>
            <h3 style={{ margin: "0 0 6px", fontSize: 16, color: T.ink }}>No children linked yet</h3>
            <p style={{ margin: 0, fontSize: 13, color: T.inkMuted }}>Your children appear here once their hub adds them with this email address.</p>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(330px, 100%), 1fr))", gap: 16 }}>
            {children.map((child, index) => <ChildCard key={child.id} child={child} index={index} label={labels.get(child.id)} ranking={rankingOf(child.id)} />)}
          </div>
        )}
      </section>
    </div>
  );
}
