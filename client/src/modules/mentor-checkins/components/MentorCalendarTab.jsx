import { useMemo, useState } from "react";
import { useMeetings } from "../hooks/useMentorCheckins";
import { childNames, toolbarSelect, workStateOf } from "../shared";
import { StateLegend, WorkCalendar, monthOf, monthRange } from "../../../components/ui/Workbench";

// Every check-in of a month on a calendar (1 Dec 2026), coloured by where it stands, by hub.
export default function MentorCalendarTab({ base }) {
  const [month, setMonth] = useState(monthOf());
  const [hubId, setHubId] = useState("");
  const range = monthRange(month);
  const { data, isLoading } = useMeetings({ view: "all", from: range.from, to: range.to, ...(hubId ? { hubId } : {}) });
  const { data: everything } = useMeetings({ view: "all" });
  const hubs = useMemo(() => [...new Map((everything?.meetings || []).map((m) => [m.hubId, m.hubName || "A hub"])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [everything]);
  const items = (data?.meetings || []).map((m) => ({
    id: m.id, date: m.date, time: m.startTime, title: `${m.parentName} · ${childNames(m)}`, state: workStateOf(m), to: `${base}/meetings/${m.id}`,
    subtitle: [m.className, m.hubName, (m.educatorNames || []).join(", ")].filter(Boolean).join(" · "),
  }));
  return (
    <WorkCalendar
      month={month}
      onMonthChange={setMonth}
      items={items}
      isLoading={isLoading}
      filters={hubs.length > 1 && (
        <select value={hubId} onChange={(e) => setHubId(e.target.value)} aria-label="Hub" style={toolbarSelect}>
          <option value="">All hubs</option>
          {hubs.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      )}
      legend={<StateLegend states={["upcoming", "today", "overdue", "with_parent", "done", "missed", "cancelled"]} />}
    />
  );
}
