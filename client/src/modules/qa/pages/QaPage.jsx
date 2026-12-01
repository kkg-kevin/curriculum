import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FiCalendar, FiCheckSquare, FiClipboard, FiFileText, FiMessageSquare, FiPlus, FiUserCheck, FiUsers } from "react-icons/fi";
import VisitList from "../components/VisitList";
import EducatorsTab from "../components/EducatorsTab";
import TemplatesTab from "../components/TemplatesTab";
import QaTodoTab from "../components/QaTodoTab";
import QaCalendarTab from "../components/QaCalendarTab";
import VisitDialog from "../components/VisitDialog";
import { useQaTodo } from "../hooks/useQa";
import { QaPageStyles, QaStyles, Tabs, font } from "../shared";
import { KpiTiles, PageHeader, WorkbenchStyles } from "../../../components/ui/Workbench";

const TABS = [
  { key: "todo", label: "To do", icon: FiCheckSquare },
  { key: "calendar", label: "Calendar", icon: FiCalendar },
  { key: "visits", label: "Visits", icon: FiClipboard },
  { key: "educators", label: "Educators", icon: FiUsers },
  { key: "templates", label: "Templates", icon: FiFileText },
];

// Quality assurance, for whoever reviews: the admin app (/qa — admins, and staff with "Quality
// assurance") and the supervisor portal (/supervisor-portal/qa — a supervisor's own educators).
// Laid out as a work page (1 Dec 2026, components/ui/Workbench.jsx): a slim header with Plan a
// visit, the figures that matter (each opens the list behind it), then To do (what needs you, with
// each row's action) · Calendar · Visits · Educators (a table; regular visits folded in) ·
// Templates. ?tab= picks the tab; the old ?tab=schedules opens Educators → Regular visits.
export default function QaPage() {
  const [params, setParams] = useSearchParams();
  const [planning, setPlanning] = useState(false);
  const { data: todo, isLoading } = useQaTodo();
  const legacySchedules = params.get("tab") === "schedules";
  const tab = TABS.some((t) => t.key === params.get("tab")) ? params.get("tab") : legacySchedules ? "educators" : "todo";

  useEffect(() => {
    if (!legacySchedules) return;
    const next = new URLSearchParams(params);
    next.set("tab", "educators"); next.set("view", "regular");
    setParams(next, { replace: true });
  }, [legacySchedules, params, setParams]);

  const go = (key, extra = {}) => {
    const next = new URLSearchParams();
    if (key !== "todo") next.set("tab", key);
    for (const [k, v] of Object.entries(extra)) next.set(k, v);
    setParams(next);
  };
  const c = todo?.counts || {};
  const attention = (c.due || 0) + (c.needVisit || 0);
  const tabs = TABS.map((t) => (t.key === "todo" ? { ...t, count: attention || null, alert: true } : t));

  return (
    <div className="qa-page wb" style={{ fontFamily: font }}>
      <QaStyles />
      <QaPageStyles />
      <WorkbenchStyles />
      <PageHeader
        title="Quality Assurance"
        subtitle="Visit educators, review how they teach against a template, and follow up. Start with To do."
        actions={<button type="button" className="wb-btn wb-btn-gold" style={{ height: 38, fontSize: 13.5 }} onClick={() => setPlanning(true)}><FiPlus size={15} /> Plan a visit</button>}
      />

      <KpiTiles loading={isLoading} tiles={[
        { key: "due", label: "Reviews due", value: c.due ?? 0, tone: "waiting", icon: FiClipboard, hint: c.overdue ? `${c.overdue} overdue` : "None overdue", onClick: () => go("todo"), active: tab === "todo" },
        { key: "week", label: "Visits this week", value: c.upcomingWeek ?? 0, tone: "info", icon: FiCalendar, hint: "Next 7 days", onClick: () => go("calendar"), active: tab === "calendar" },
        { key: "need", label: "Need a visit", value: c.needVisit ?? 0, tone: "waiting", icon: FiUsers, hint: `Of ${c.educators ?? 0} educators`, onClick: () => go("educators", { show: "need" }), active: tab === "educators" && params.get("show") === "need" },
        { key: "replies", label: "New replies", value: c.replies ?? 0, tone: "info", icon: FiMessageSquare, hint: "Last 2 weeks", onClick: () => go("todo") },
        { key: "month", label: "Reports this month", value: c.reportsThisMonth ?? 0, tone: "good", icon: FiUserCheck, hint: "Sent so far", onClick: () => go("visits", { view: "submitted" }), active: tab === "visits" && params.get("view") === "submitted" },
      ]} />

      <Tabs tabs={tabs} value={tab} onChange={(key) => go(key)} label="Quality assurance" />

      {tab === "todo" && <QaTodoTab todo={todo} isLoading={isLoading} />}
      {tab === "calendar" && <QaCalendarTab />}
      {tab === "visits" && <VisitList key={params.get("view") || "due"} initialView={["due", "upcoming", "submitted", "all"].includes(params.get("view")) ? params.get("view") : "due"} />}
      {tab === "educators" && <EducatorsTab key={params.get("show") || "all"} />}
      {tab === "templates" && <TemplatesTab />}
      {planning && <VisitDialog onClose={() => setPlanning(false)} />}
    </div>
  );
}
