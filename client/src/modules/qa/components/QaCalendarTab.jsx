import { useMemo, useState } from "react";
import { useQaEducators, useQaVisits } from "../hooks/useQa";
import { toolbarSelect, useQaBase, visitPath, workStateOf, VISIT_TYPE } from "../shared";
import { StateLegend, WorkCalendar, monthOf, monthRange } from "../../../components/ui/Workbench";

// Every visit of a month on a calendar (1 Dec 2026), coloured by where it stands, by educator and hub.
export default function QaCalendarTab() {
  const base = useQaBase();
  const [month, setMonth] = useState(monthOf());
  const [filters, setFilters] = useState({ teacherId: "", hubId: "" });
  const { data: educators = [] } = useQaEducators();
  const hubs = useMemo(() => [...new Map(educators.flatMap((e) => e.hubs).map((h) => [h.id, h])).values()].sort((a, b) => a.name.localeCompare(b.name)), [educators]);
  const range = monthRange(month);
  const params = { view: "all", limit: 500, from: range.from, to: range.to, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
  const { data, isLoading } = useQaVisits(params);
  const items = (data?.visits || []).map((v) => ({
    id: v.id, date: v.scheduledDate, title: v.teacherName, state: workStateOf(v), to: visitPath(base, v.id),
    subtitle: [v.hubName, v.reviewerName && `by ${v.reviewerName}`, v.templateName, VISIT_TYPE[v.visitType]?.label].filter(Boolean).join(" · "),
  }));
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  return (
    <WorkCalendar
      month={month}
      onMonthChange={setMonth}
      items={items}
      isLoading={isLoading}
      filters={(
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select value={filters.teacherId} onChange={set("teacherId")} aria-label="Educator" style={toolbarSelect}>
            <option value="">All educators</option>
            {educators.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          {hubs.length > 1 && (
            <select value={filters.hubId} onChange={set("hubId")} aria-label="Hub" style={toolbarSelect}>
              <option value="">All hubs</option>
              {hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          )}
        </div>
      )}
      legend={<StateLegend states={["upcoming", "due_today", "overdue", "done", "cancelled"]} />}
    />
  );
}
