import { useState } from "react";
import { useCheckinHubs, useCheckinSessions } from "../hooks/useCheckins";
import { FORMAT_LABEL, sessionWork, toolbarSelect, useCheckinsBase } from "../shared";
import { StateLegend, WorkCalendar, monthOf, monthRange } from "../../../components/ui/Workbench";

// Every check-in of a month on a calendar (1 Dec 2026), coloured by where it stands, by hub.
// Managers see every hub's; an Account Manager / Training Lead the ones they run.
export default function HubCalendarTab({ scope = "all" }) {
  const base = useCheckinsBase();
  const [month, setMonth] = useState(monthOf());
  const [hubId, setHubId] = useState("");
  const range = monthRange(month);
  const { data: hubs = [] } = useCheckinHubs();
  const { data, isLoading } = useCheckinSessions({ scope, view: "all", from: range.from, to: range.to, limit: 500, ...(hubId ? { hubId } : {}) });
  const items = (data?.sessions || []).map((s) => ({
    id: s.id, date: s.scheduledDate, title: s.hubName || "Hub", state: sessionWork(s).state, to: `${base}/sessions/${s.id}`,
    subtitle: [FORMAT_LABEL[s.format], [s.accountManagerName, s.trainingLeadName].filter(Boolean).join(" & "), s.score != null ? `${s.score}%` : null].filter(Boolean).join(" · "),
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
          {hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
      )}
      legend={<StateLegend states={["upcoming", "due_today", "overdue", "done"]} />}
    />
  );
}
