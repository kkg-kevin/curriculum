import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FiBookOpen, FiCalendar, FiCheckCircle, FiCheckSquare, FiClipboard, FiEdit3, FiFileText, FiLayers, FiList, FiMapPin, FiPlus, FiSearch, FiThumbsUp, FiVideo, FiZap } from "react-icons/fi";
import { usePermissions } from "../../../hooks/usePermissions";
import { useMeetings, useMentorTodo, useRounds } from "../hooks/useMentorCheckins";
import MentorTodoTab from "../components/MentorTodoTab";
import ManagerMeetingsTab from "../components/ManagerMeetingsTab";
import MentorCalendarTab from "../components/MentorCalendarTab";
import AutomaticTab from "../components/AutomaticTab";
import { KpiTiles, PageHeader, WorkbenchStyles } from "../../../components/ui/Workbench";
import MeetingList from "../components/MeetingList";
// Templates are QA's own screen, saving to parent–mentor check-ins (qa/templateSources.js).
import TemplatesTab from "../../qa/components/TemplatesTab";
import { CheckinStyles, Empty, FORMAT_LABEL, Pill, Segmented, T, Tabs, btn, card, font, formatDate, formatDateTime, hint, input, stateFor, toolbar, toolbarSelect, useMentorBase } from "../shared";

const VIEWER_OF_BASE = {
  "/mentor-checkins": "manager",
  "/teacher-portal/mentor-checkins": "educator",
  "/parent/mentor-checkins": "parent",
  "/school-portal/mentor-checkins": "hub",
  "/supervisor-portal/mentor-checkins": "supervisor",
};

const INTRO = {
  manager: "One-to-one check-ins between a class's educators and each family about how their child is doing. Pick a class, and the times are drawn at random for its families. At least 3 days ahead. The educators and parents take it from there.",
  educator: "Your check-ins with the families of your classes, one at a time. After each, write a short report. The parent reads it and approves it.",
  parent: "One-to-one talks with your child's mentor about how they're doing. Confirm your time or pick another that suits you; afterwards, read the mentor's report and approve it.",
  hub: "When your classes' educators are meeting each family, and where each check-in stands.",
  supervisor: "When your educators are meeting their classes' families, where each check-in stands, and the reports they wrote.",
};

// One round: a class's check-ins.
function RoundRow({ round, base }) {
  const c = round.counts;
  return (
    <Link to={`${base}/rounds/${round.id}`} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", padding: "14px 18px", borderTop: "1px solid #F3F4F6", textDecoration: "none", color: "inherit" }}>
      <div style={{ flex: "1 1 300px", minWidth: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14, color: T.ink }}>{round.className}</strong>
          <span style={{ fontSize: 13, color: T.inkMuted }}>{round.hubName}</span>
          <Pill look={{ bg: "#F3F4F6", color: "#374151" }}>{round.format === "online" ? <><FiVideo size={11} /> {FORMAT_LABEL.online}</> : <><FiMapPin size={11} /> {round.location || FORMAT_LABEL.in_person}</>}</Pill>
          {round.templateName && <Pill look={{ bg: "#F5F3FF", color: "#6D28D9" }}>{round.templateName}</Pill>}
          {round.status === "cancelled" && <Pill look={{ bg: "#FEF2F2", color: "#B91C1C" }}>Cancelled</Pill>}
          {round.auto && <Pill look={{ bg: "#FFF5E1", color: "#7A4F00" }}><FiZap size={11} /> Automatic</Pill>}
        </div>
        <div style={{ marginTop: 4, fontSize: 12.5, color: T.inkMuted, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <span><FiCalendar size={12} style={{ verticalAlign: -1 }} /> {formatDate(round.windowStart, { day: "numeric", month: "short" })} – {formatDate(round.windowEnd, { day: "numeric", month: "short", year: "numeric" })}</span>
          <span>{round.educatorNames.join(", ") || "No educators"}</span>
        </div>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", flexShrink: 0 }}>
        <Pill look={{ bg: "#EFF6FF", color: "#1D4ED8" }}>{c.total} famil{c.total === 1 ? "y" : "ies"}</Pill>
        {c.upcoming > 0 && <Pill look={{ bg: "#F0F9FF", color: "#075985" }}>{c.upcoming} coming · {c.confirmed} confirmed</Pill>}
        {c.reportDue > 0 && <Pill look={{ bg: "#FFFBEB", color: "#B45309" }}>{c.reportDue} report{c.reportDue === 1 ? "" : "s"} due</Pill>}
        {c.awaitingApproval > 0 && <Pill look={{ bg: "#F5F3FF", color: "#6D28D9" }}>{c.awaitingApproval} with parents</Pill>}
        {c.approved > 0 && <Pill look={{ bg: "#ECFDF5", color: "#047857" }}>{c.approved} approved</Pill>}
        {c.missed > 0 && <Pill look={{ bg: "#FEF2F2", color: "#B91C1C" }}>{c.missed} missed</Pill>}
      </div>
    </Link>
  );
}

function RoundsTab({ base, canManage }) {
  const [status, setStatus] = useState("published");
  const navigate = useNavigate();
  const { data = [], isLoading, isError, error } = useRounds({ status });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={toolbar}>
        <Segmented label="Show" options={[{ key: "published", label: "Active" }, { key: "cancelled", label: "Cancelled" }]} value={status} onChange={setStatus} />
        {canManage && <button type="button" className="ci-btn" onClick={() => navigate(`${base}/rounds/new`)} style={btn("primary")}><FiPlus size={15} /> Set up check-ins</button>}
      </div>
      <section style={{ ...card, overflow: "hidden" }}>
        {isLoading && <p style={{ ...hint, padding: 18 }}>Loading…</p>}
        {isError && <p style={{ ...hint, padding: 18, color: "#B91C1C" }}>{error?.message || "The check-ins couldn't be loaded."}</p>}
        {!isLoading && !isError && data.length === 0 && (
          <Empty title={status === "published" ? "No parent check-ins set up" : "Nothing cancelled"}>
            {status === "published" && canManage ? "Set up check-ins for a class. Its families get their times at random." : null}
          </Empty>
        )}
        {data.map((r) => <RoundRow key={r.id} round={r} base={base} />)}
      </section>
    </div>
  );
}

function MeetingsTab({ base, viewer, roundId }) {
  const [view, setView] = useState("coming");
  const { data, isLoading, isError, error } = useMeetings({ view, ...(roundId ? { roundId } : {}) });
  const counts = data?.counts || {};
  const todoLabel = viewer === "parent" ? "To approve" : viewer === "educator" ? "Reports to write" : "Report due";
  const options = [
    { key: "coming", label: `Coming up${counts.coming ? ` (${counts.coming})` : ""}` },
    { key: "todo", label: `${todoLabel}${counts.todo ? ` (${counts.todo})` : ""}` },
    { key: "done", label: "Done" },
    { key: "all", label: "All" },
  ];
  const empty = {
    coming: viewer === "parent" ? "No check-ins coming up" : "Nothing coming up",
    todo: viewer === "parent" ? "No reports waiting for you" : "No reports waiting",
    done: "Nothing finished yet",
    all: "No check-ins yet",
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={toolbar}><Segmented label="Show" options={options} value={view} onChange={setView} /></div>
      <section style={{ ...card, overflow: "hidden" }}>
        {isLoading && <p style={{ ...hint, padding: 18 }}>Loading…</p>}
        {isError && <p style={{ ...hint, padding: 18, color: "#B91C1C" }}>{error?.message || "The check-ins couldn't be loaded."}</p>}
        {!isLoading && !isError && <MeetingList meetings={data?.meetings || []} viewer={viewer} base={base} emptyTitle={empty[view]} emptyText={viewer === "parent" && (view === "coming" || view === "all") ? (
          // A next step for a parent with nothing yet (4 Dec 2026).
          <>Your child&apos;s mentors set these up, and you&apos;ll get a notice to confirm a time. Need help sooner? <Link to="/parent/bookings/new" style={{ color: T.accentMid, fontWeight: 700 }}>Book a mentor session</Link>.</>
        ) : null} />}
      </section>
    </div>
  );
}

// Every written report (17 Nov 2026) — one place to find them instead of opening each round:
// with the parent or approved, newest first. Each row names the learner, the parent, the mentors,
// the hub and the class, and opens the report. Search and the hub filter work on what's loaded.
function ReportsTab({ base }) {
  const [state, setState] = useState("all");
  const [hubId, setHubId] = useState("");
  const [search, setSearch] = useState("");
  const { data, isLoading, isError, error } = useMeetings({ view: "reports" });
  const meetings = data?.meetings || [];
  const hubs = useMemo(() => [...new Map(meetings.map((m) => [m.hubId, m.hubName || "A hub"])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [meetings]);
  const counts = { all: meetings.length, awaiting_approval: meetings.filter((m) => m.state === "awaiting_approval").length, approved: meetings.filter((m) => m.state === "approved").length };
  const q = search.trim().toLowerCase();
  const shown = meetings.filter((m) => (state === "all" || m.state === state) && (!hubId || m.hubId === hubId) && (!q || [
    ...(m.learners || []).map((l) => l.name), m.parentName, ...(m.educatorNames || []), m.className, m.hubName,
  ].join(" ").toLowerCase().includes(q)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={toolbar}>
        <Segmented label="Show" value={state} onChange={setState} options={[
          { key: "all", label: `All (${counts.all})` },
          { key: "awaiting_approval", label: `With the parent (${counts.awaiting_approval})` },
          { key: "approved", label: `Approved (${counts.approved})` },
        ]} />
        <label style={{ position: "relative", flex: "1 1 220px", maxWidth: 360 }}>
          <FiSearch size={14} aria-hidden style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.inkMuted }} />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Learner, parent, mentor, class…" aria-label="Search reports" style={{ ...input, paddingLeft: 30 }} />
        </label>
        {hubs.length > 1 && (
          <select value={hubId} onChange={(e) => setHubId(e.target.value)} aria-label="Hub" style={toolbarSelect}>
            <option value="">All hubs</option>
            {hubs.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
      </div>
      <section style={{ ...card, overflow: "hidden" }}>
        {isLoading && <p style={{ ...hint, padding: 18 }}>Loading…</p>}
        {isError && <p style={{ ...hint, padding: 18, color: "#B91C1C" }}>{error?.message || "The reports couldn't be loaded."}</p>}
        {!isLoading && !isError && shown.length === 0 && (
          <Empty title={meetings.length ? "No report matches" : "No reports yet"}>{meetings.length ? "Try another search or filter." : "A report appears here once an educator writes up a check-in."}</Empty>
        )}
        {shown.map((m) => (
          <Link key={m.id} to={`${base}/meetings/${m.id}`} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", padding: "14px 18px", borderTop: "1px solid #F3F4F6", textDecoration: "none", color: "inherit" }}>
            <span aria-hidden style={{ width: 38, height: 38, borderRadius: 11, background: "#F5F3FF", color: "#6D28D9", display: "grid", placeItems: "center", flexShrink: 0 }}><FiBookOpen size={17} /></span>
            <div style={{ flex: "1 1 320px", minWidth: 0 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ fontSize: 14, color: T.ink }}>{(m.learners || []).map((l) => l.name).join(", ") || "Learner"}</strong>
                <Pill look={stateFor(m.state, "manager")} />
                {m.score != null && <Pill look={{ bg: "#EFF6FF", color: "#1D4ED8", label: `Score ${m.score}%` }} />}
              </div>
              <div style={{ marginTop: 4, fontSize: 12.5, color: T.inkMuted, display: "flex", gap: 12, flexWrap: "wrap" }}>
                <span><strong style={{ color: "#374151" }}>Parent:</strong> {m.parentName}</span>
                <span><strong style={{ color: "#374151" }}>Mentor{(m.educatorNames || []).length === 1 ? "" : "s"}:</strong> {(m.educatorNames || []).join(", ") || "—"}</span>
                <span>{m.hubName}{m.className ? ` · ${m.className}` : ""}</span>
              </div>
            </div>
            <div style={{ flexShrink: 0, textAlign: "right", fontSize: 12, color: T.inkMuted, lineHeight: 1.5 }}>
              <div><FiCalendar size={12} style={{ verticalAlign: -1 }} /> Check-in {formatDate(m.date, { day: "numeric", month: "short", year: "numeric" })}</div>
              <div>Written {formatDateTime(m.reportSubmittedAt)}</div>
            </div>
          </Link>
        ))}
      </section>
    </div>
  );
}

// Parent–mentor check-ins. The admin app: every class's rounds (set one up, open its schedule)
// and the templates. The teacher, hub and supervisor portals: their check-ins one by one, and by
// class. The parent portal: their own check-ins. ?tab= picks the tab; ?round= narrows the list.
export default function MentorCheckinsPage() {
  const base = useMentorBase();
  const viewer = VIEWER_OF_BASE[base] || "manager";
  const { can } = usePermissions();
  const canManage = viewer === "manager" && (can("mentor-checkins", "create") || can("mentor-checkins", "edit"));
  const [params, setParams] = useSearchParams();
  const roundId = params.get("round") || undefined;
  const isManager = viewer === "manager";
  const { data: todo, isLoading: todoLoading } = useMentorTodo({ enabled: isManager });
  const tc = todo?.counts || {};
  // The managers' work page (1 Dec 2026): To do first, then a calendar, every check-in, the rounds
  // by class ("rounds" kept as the address so older links work), the reports and the templates.
  const tabs = isManager
    ? [
      { key: "todo", label: "To do", icon: FiCheckSquare, count: (tc.reportsOverdue || 0) + (tc.unconfirmed || 0) + (tc.withParent || 0) || null, alert: true },
      { key: "calendar", label: "Calendar", icon: FiCalendar },
      { key: "checkins", label: "Check-ins", icon: FiList },
      { key: "rounds", label: "By class", icon: FiLayers },
      // Rules that set check-ins up by themselves (1 Dec 2026).
      { key: "auto", label: "Automatic", icon: FiZap, count: tc.autoProblems || null, alert: true },
      { key: "reports", label: "Reports", icon: FiBookOpen },
      { key: "templates", label: "Templates", icon: FiFileText },
    ]
    : viewer === "parent"
    ? []
    : [{ key: "mine", label: "Check-ins", icon: FiClipboard }, { key: "classes", label: "By class", icon: FiLayers },
      // A supervisor reads their educators' reports too (17 Nov 2026).
      ...(viewer === "supervisor" ? [{ key: "reports", label: "Reports", icon: FiBookOpen }] : [])];
  const fallback = tabs[0]?.key;
  const tab = tabs.some((t) => t.key === params.get("tab")) ? params.get("tab") : fallback;
  const setTab = (key) => {
    const next = new URLSearchParams(params);
    if (key === fallback) next.delete("tab"); else next.set("tab", key);
    next.delete("round");
    setParams(next);
  };

  const go = (key, extra = {}) => {
    const next = new URLSearchParams();
    if (key !== fallback) next.set("tab", key);
    for (const [k, v] of Object.entries(extra)) next.set(k, v);
    setParams(next);
  };

  return (
    <div className="wb" style={{ fontFamily: font }}>
      <CheckinStyles />
      <WorkbenchStyles />
      <PageHeader
        title={viewer === "parent" ? "Mentor Check-ins" : "Parent–Mentor Check-ins"}
        subtitle={isManager ? "A class's educators meet each family about how their child is doing. Start with To do." : INTRO[viewer]}
        actions={isManager && canManage && <Link to={`${base}/rounds/new`} className="wb-btn wb-btn-gold" style={{ height: 38, fontSize: 13.5 }}><FiPlus size={15} /> Set up check-ins</Link>}
      />

      {isManager && (
        <KpiTiles loading={todoLoading} tiles={[
          { key: "reports", label: "Reports overdue", value: tc.reportsOverdue ?? 0, tone: "waiting", icon: FiEdit3, hint: "Happened, not written up", onClick: () => go("todo"), active: tab === "todo" },
          { key: "unconfirmed", label: "Not confirmed", value: tc.unconfirmed ?? 0, tone: "waiting", icon: FiCheckCircle, hint: "Coming within a week", onClick: () => go("checkins", { state: "unconfirmed" }), active: tab === "checkins" && params.get("state") === "unconfirmed" },
          { key: "week", label: "This week", value: tc.upcomingWeek ?? 0, tone: "info", icon: FiCalendar, hint: "Check-ins in the next 7 days", onClick: () => go("calendar"), active: tab === "calendar" },
          { key: "parent", label: "With parents", value: tc.withParent ?? 0, tone: "waiting", icon: FiThumbsUp, hint: "Waiting 3+ days to approve", onClick: () => go("todo") },
          { key: "classes", label: "Classes without", value: tc.classesWithout ?? 0, tone: "info", icon: FiLayers, hint: "No check-ins lately", onClick: () => go("todo") },
        ]} />
      )}

      {tabs.length > 0 && <Tabs tabs={tabs} value={tab} onChange={setTab} label="Parent–mentor check-ins" />}

      {viewer === "manager" ? (
        <>
          {tab === "todo" && <MentorTodoTab todo={todo} isLoading={todoLoading} base={base} canManage={canManage} />}
          {tab === "calendar" && <MentorCalendarTab base={base} />}
          {tab === "checkins" && <ManagerMeetingsTab key={params.get("state") || "any"} base={base} canManage={canManage} initialState={params.get("state") || ""} />}
          {tab === "rounds" && <RoundsTab base={base} canManage={canManage} />}
          {tab === "auto" && <AutomaticTab base={base} canManage={canManage} />}
          {tab === "templates" && <TemplatesTab source="mentor" />}
          {tab === "reports" && <ReportsTab base={base} />}
        </>
      ) : tab === "reports" ? (
        <ReportsTab base={base} />
      ) : viewer === "parent" || tab === "mine" ? (
        <>
          {roundId && (
            <p style={{ ...hint, fontSize: 13, margin: "0 0 10px" }}>
              Showing one class&apos;s check-ins. <button type="button" onClick={() => setTab("mine")} style={{ border: 0, background: "none", padding: 0, color: T.accentMid, fontWeight: 700, cursor: "pointer", fontFamily: font }}>Show all</button>
            </p>
          )}
          <MeetingsTab key={roundId || "all"} base={base} viewer={viewer} roundId={roundId} />
        </>
      ) : (
        <RoundsTab base={base} canManage={false} />
      )}
    </div>
  );
}
