import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiCalendar, FiCheckCircle, FiMapPin, FiSearch, FiVideo } from "react-icons/fi";
import { useMeetings } from "../hooks/useMentorCheckins";
import MeetingActions from "./MeetingActions";
import { FORMAT_LABEL, T, childNames, formatDate, input, toolbarSelect, workLabelOf, workStateOf } from "../shared";
import { RowMeta, RowTitle, StatePill, TodoRow, wbCard } from "../../../components/ui/Workbench";

const STATES = [
  { key: "", label: "Any state" },
  { key: "report_due", label: "Report overdue" },
  { key: "unconfirmed", label: "Not confirmed" },
  { key: "upcoming", label: "Upcoming" },
  { key: "today", label: "Today" },
  { key: "awaiting_approval", label: "With the parent" },
  { key: "approved", label: "Done" },
  { key: "missed", label: "Missed" },
  { key: "cancelled", label: "Cancelled" },
];

// Every check-in across every class (1 Dec 2026, managers) — one list instead of opening each
// round: filter by hub, class, educator, state and dates, search a family, act on each row.
export default function ManagerMeetingsTab({ base, canManage, initialState = "" }) {
  const [filters, setFilters] = useState({ state: initialState, hubId: "", classId: "", teacherId: "", from: "", to: "" });
  const [search, setSearch] = useState("");
  const params = { view: "all", ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
  const { data, isLoading, isError, error } = useMeetings(params);
  const { data: everything } = useMeetings({ view: "all" }); // what the hub / class / educator lists offer
  const meetings = data?.meetings || [];
  const options = useMemo(() => {
    const all = everything?.meetings || [];
    const hubs = new Map(); const classes = new Map(); const educators = new Map();
    for (const m of all) {
      if (m.hubId) hubs.set(m.hubId, m.hubName || "A hub");
      if (m.classId && (!filters.hubId || m.hubId === filters.hubId)) classes.set(m.classId, `${m.className}${m.hubName ? ` · ${m.hubName}` : ""}`);
      (m.educatorIds || []).forEach((id, i) => educators.set(id, m.educatorNames?.[i] || "Educator"));
    }
    const sorted = (map) => [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    return { hubs: sorted(hubs), classes: sorted(classes), educators: sorted(educators) };
  }, [everything, filters.hubId]);
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, ...(key === "hubId" ? { classId: "" } : {}) }));
  const q = search.trim().toLowerCase();
  const shown = q ? meetings.filter((m) => [m.parentName, ...(m.learners || []).map((l) => l.name), ...(m.educatorNames || []), m.className, m.hubName].join(" ").toLowerCase().includes(q)) : meetings;
  const filtered = Object.values(filters).some(Boolean) || q;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
          <FiSearch size={14} aria-hidden style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.inkMuted }} />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Parent, learner, educator, class…" aria-label="Search check-ins" style={{ ...input, paddingLeft: 30 }} />
        </label>
        <select value={filters.state} onChange={set("state")} aria-label="State" style={toolbarSelect}>{STATES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        {options.hubs.length > 1 && (
          <select value={filters.hubId} onChange={set("hubId")} aria-label="Hub" style={toolbarSelect}>
            <option value="">All hubs</option>{options.hubs.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <select value={filters.classId} onChange={set("classId")} aria-label="Class" style={toolbarSelect}>
          <option value="">All classes</option>{options.classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select value={filters.teacherId} onChange={set("teacherId")} aria-label="Educator" style={toolbarSelect}>
          <option value="">All educators</option>{options.educators.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <input type="date" value={filters.from} onChange={set("from")} aria-label="From" style={{ ...toolbarSelect, width: 150 }} />
        <input type="date" value={filters.to} onChange={set("to")} aria-label="To" style={{ ...toolbarSelect, width: 150 }} />
        {filtered && <button type="button" className="wb-btn wb-btn-quiet" onClick={() => { setFilters({ state: "", hubId: "", classId: "", teacherId: "", from: "", to: "" }); setSearch(""); }}>Clear</button>}
      </div>
      <section style={{ ...wbCard, overflow: "hidden" }}>
        <div style={{ padding: "10px 16px", fontSize: 12.5, color: "#5B6475" }}>{isLoading ? "Loading…" : `${shown.length} check-in${shown.length === 1 ? "" : "s"}${data?.meetings?.length === 300 ? " (the first 300 — narrow the filters)" : ""}`}</div>
        {isError && <p style={{ margin: 0, padding: "0 16px 14px", color: "#B91C1C", fontSize: 13 }}>{error?.message || "The check-ins couldn't be loaded."}</p>}
        {!isLoading && shown.length === 0 && <p style={{ margin: 0, padding: "12px 16px 18px", borderTop: "1px solid #EEF1F5", fontSize: 13, color: "#5B6475" }}>{filtered ? "No check-in matches — try other filters." : "No check-ins yet. Set some up for a class."}</p>}
        {shown.map((m) => (
          <TodoRow key={m.id} actions={<>
            <MeetingActions m={m} canManage={canManage} />
            <Link to={`${base}/meetings/${m.id}`} className="wb-btn wb-btn-quiet">Open <FiArrowRight size={13} /></Link>
          </>}>
            <RowTitle to={`${base}/meetings/${m.id}`} extra={<>
              <StatePill state={workStateOf(m)} label={workLabelOf(m)} />
              {["upcoming", "today"].includes(m.state) && (m.confirmed
                ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, fontWeight: 700, color: "#25476a" }}><FiCheckCircle size={12} /> Confirmed</span>
                : <span style={{ fontSize: 11.5, fontWeight: 700, color: "#7A4F00" }}>Not confirmed</span>)}
              {m.score != null && <span style={{ fontSize: 11.5, fontWeight: 800, color: "#25476a" }}>{m.score}%</span>}
            </>}>{m.parentName} · {childNames(m)}</RowTitle>
            <RowMeta>
              <span><FiCalendar size={12} style={{ verticalAlign: -1 }} /> {formatDate(m.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} · {m.startTime}–{m.endTime}</span>
              <span>{m.className}{m.hubName ? ` · ${m.hubName}` : ""}</span>
              <span>{(m.educatorNames || []).join(", ") || "No educator"}</span>
              <span>{m.format === "online" ? <FiVideo size={12} style={{ verticalAlign: -1 }} /> : <FiMapPin size={12} style={{ verticalAlign: -1 }} />} {m.format === "online" ? FORMAT_LABEL.online : m.location || FORMAT_LABEL.in_person}</span>
            </RowMeta>
          </TodoRow>
        ))}
      </section>
    </div>
  );
}
