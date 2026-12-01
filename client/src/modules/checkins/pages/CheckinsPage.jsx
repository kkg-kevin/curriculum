import { useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { usePermissions } from "../../../hooks/usePermissions";
import { useAuth } from "../../../context/AuthContext";
import CheckinList from "../components/CheckinList";
import SchedulesTab from "../components/SchedulesTab";
import TasksTab from "../components/TasksTab";
import HubTodoTab from "../components/HubTodoTab";
import HubCalendarTab from "../components/HubCalendarTab";
import ScheduleDialog from "../components/ScheduleDialog";
import { useCheckinTodo } from "../hooks/useCheckins";
// Templates are QA's own screen, saving to check-ins (qa/templateSources.js).
import TemplatesTab from "../../qa/components/TemplatesTab";
import { FiCalendar, FiCheckSquare, FiClipboard, FiEdit3, FiFileText, FiGrid, FiHome, FiList, FiPlus, FiRepeat } from "react-icons/fi";
import { CheckinStyles, Tabs, font, isHubViewer, isParticipantViewer } from "../shared";
import { KpiTiles, PageHeader, WorkbenchStyles } from "../../../components/ui/Workbench";

// Hub check-ins, laid out as a work page (1 Dec 2026, components/ui/Workbench.jsx — the same as
// Quality Assurance and Parent–Mentor Check-ins). The people who run check-ins — the workspace's
// admins and staff with "Hub check-ins: schedules & every hub" (managers), and a hub's Account
// Manager / Training Lead in the hub portal — get a slim header, the figures that matter, and
// To do first (their reports to write, reports waiting on others with Remind, tasks past their
// deadline, hubs with no check-ins), then a Calendar, the check-ins, the tasks, and for managers
// the Schedules and Templates. The hub's own login and anyone only taking part keep their one
// read-only list. ?tab= picks the tab (older links' "mine" / "tasks" still open).
export default function CheckinsPage() {
  const { can } = usePermissions();
  const { user } = useAuth();
  // The hub's own login reading its check-ins.
  const hubViewer = isHubViewer(user);
  // An educator taking part: just the check-ins they're on.
  const participantViewer = isParticipantViewer(user);
  // The hub portal's hub switcher (useSchoolPortalScope) — which hub's check-ins the hub reads.
  const { selectedHubId } = useOutletContext() || {};
  const isManager = !user?.hubLead && !hubViewer && can("checkins-manage", "view");
  const canManage = isManager && (can("checkins-manage", "create") || can("checkins-manage", "edit"));
  const runsCheckins = !hubViewer && !participantViewer;
  const { data: todo, isLoading: todoLoading } = useCheckinTodo({ enabled: runsCheckins });
  const [params, setParams] = useSearchParams();
  const [settingUp, setSettingUp] = useState(false);
  const c = todo?.counts || {};

  const tabs = [
    { key: "todo", label: "To do", icon: FiCheckSquare, count: (c.reportsDue || 0) + (c.tasksDue || 0) || null, alert: true },
    { key: "calendar", label: "Calendar", icon: FiCalendar },
    ...(isManager ? [
      { key: "all", label: "Check-ins", icon: FiGrid },
      { key: "all-tasks", label: "Tasks", icon: FiList },
      { key: "schedules", label: "Schedules", icon: FiRepeat },
      { key: "templates", label: "Templates", icon: FiFileText },
    ] : [
      { key: "mine", label: "My check-ins", icon: FiClipboard },
      { key: "tasks", label: "My tasks", icon: FiList },
    ]),
  ];
  // Older links: a manager's "mine" / "tasks" open the same lists, filtered to them.
  const asked = params.get("tab");
  const legacy = isManager && (asked === "mine" || asked === "tasks");
  const tab = legacy ? (asked === "mine" ? "all" : "all-tasks") : tabs.some((t) => t.key === asked) ? asked : "todo";
  const go = (key) => {
    const next = new URLSearchParams();
    if (key !== "todo") next.set("tab", key);
    setParams(next);
  };

  const subtitle = participantViewer
    ? "The hub check-ins you've been asked to take part in — when they are, the link to join an online one, and each report once it's written."
    : user?.role === "supervisor"
    ? "Regular check-ins on how the hubs your educators work at are running, and each report once it's written: the highs, the lows and the resolutions."
    : hubViewer
    ? "Regular check-ins on how your hub is running, with your Account Manager and Training Lead. After each one they write a report: the highs, the lows and the resolutions."
    : "Regular check-ins on how each hub is running: the report after each, and the tasks it sets. Start with To do.";

  return (
    <div className="wb" style={{ fontFamily: font }}>
      <CheckinStyles />
      <WorkbenchStyles />
      <PageHeader
        title="Hub Check-ins"
        subtitle={subtitle}
        actions={canManage && <button type="button" className="wb-btn wb-btn-gold" style={{ height: 38, fontSize: 13.5 }} onClick={() => setSettingUp(true)}><FiPlus size={15} /> Set up check-ins</button>}
      />

      {participantViewer ? (
        <CheckinList key="taking-part" scope="mine" hubView participantView />
      ) : hubViewer ? (
        <CheckinList key={selectedHubId || "hub"} scope="mine" hubView hubId={selectedHubId} />
      ) : (
        <>
          <KpiTiles loading={todoLoading} tiles={[
            { key: "due", label: isManager ? "Reports due" : "Your reports due", value: c.reportsDue ?? 0, tone: "waiting", icon: FiEdit3, hint: c.overdue ? `${c.overdue} overdue` : "None overdue", onClick: () => go("todo"), active: tab === "todo" },
            { key: "week", label: "This week", value: c.upcomingWeek ?? 0, tone: "info", icon: FiCalendar, hint: "Check-ins in the next 7 days", onClick: () => go("calendar"), active: tab === "calendar" },
            { key: "tasks", label: "Tasks past deadline", value: c.tasksDue ?? 0, tone: "waiting", icon: FiCheckSquare, hint: c.tasksOverdue ? `${c.tasksOverdue} overdue` : "Due today or earlier", onClick: () => go("todo") },
            ...(isManager ? [{ key: "hubs", label: "Hubs without", value: c.hubsWithout ?? 0, tone: "info", icon: FiHome, hint: "No check-ins set up", onClick: () => go("todo") }] : []),
            { key: "month", label: "Reports this month", value: c.reportsThisMonth ?? 0, tone: "good", icon: FiClipboard, hint: "Sent so far", onClick: () => go(isManager ? "all" : "mine") },
          ]} />

          <Tabs tabs={tabs} value={tab} onChange={go} label="Hub check-ins" />

          {tab === "todo" && <HubTodoTab todo={todo} isLoading={todoLoading} canManage={canManage} />}
          {tab === "calendar" && <HubCalendarTab scope={isManager ? "all" : "mine"} />}
          {tab === "all" && isManager && <CheckinList key={legacy ? "all-mine" : "all"} scope={legacy ? "mine" : "all"} />}
          {tab === "all-tasks" && isManager && <TasksTab key={legacy ? "tasks-mine" : "all-tasks"} scope={legacy ? "mine" : "all"} />}
          {tab === "schedules" && isManager && <SchedulesTab canManage={canManage} />}
          {tab === "templates" && isManager && <TemplatesTab source="checkins" />}
          {tab === "mine" && !isManager && <CheckinList key="mine" scope="mine" />}
          {tab === "tasks" && !isManager && <TasksTab key="tasks" scope="mine" />}
        </>
      )}
      {settingUp && <ScheduleDialog onClose={() => setSettingUp(false)} />}
    </div>
  );
}
