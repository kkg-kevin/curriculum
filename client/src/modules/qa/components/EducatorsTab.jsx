import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FiArrowDown, FiArrowRight, FiArrowUp, FiCalendar, FiEdit2, FiGrid, FiList, FiMapPin, FiPlus, FiRepeat, FiSearch } from "react-icons/fi";
import { useAuth } from "../../../context/AuthContext";
import { useQaEducators, useQaSchedules } from "../hooks/useQa";
import VisitDialog from "./VisitDialog";
import SchedulesTab from "./SchedulesTab";
import { BulkPlanDialog } from "./PlanningDialogs";
import { Empty, FREQUENCY_LABEL, ScoreBadge, Segmented, T, VisitTypePill, btn, card, formatDate, hint, input } from "../shared";
import { SelectionBar, plural, useIsWide } from "../../../components/ui/Workbench";
import { readLocal, writeLocal } from "../../../utils/safeStorage";

// Where an educator's own page is: the admin app's educator page (with its Quality reviews), or the
// supervisor portal's.
export const educatorPagePath = (role, id) => (role === "supervisor" ? `/supervisor-portal/educators/${id}` : `/teachers/${id}/view`);

const FILTERS = [
  { key: "all", label: "All", test: () => true },
  { key: "need", label: "Need a visit", test: (e) => e.needsVisit },
  { key: "due", label: "Review due", test: (e) => e.due > 0 },
  { key: "noRegular", label: "No regular visits", test: (e) => !e.regular },
];
const SORTS = {
  name: (a, b) => a.name.localeCompare(b.name),
  last: (a, b) => (b.daysSinceReport ?? 1e6) - (a.daysSinceReport ?? 1e6),
  average: (a, b) => (a.averageScore ?? 1e6) - (b.averageScore ?? 1e6),
  next: (a, b) => (a.nextVisit?.date || "9999").localeCompare(b.nextVisit?.date || "9999"),
};

const initials = (name) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
function Avatar({ e, size = 36 }) {
  return e.photo
    ? <img src={e.photo} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
    : <span aria-hidden="true" style={{ width: size, height: size, borderRadius: "50%", background: "linear-gradient(135deg, #25476a, #2e7db5)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, fontSize: size * 0.36, flexShrink: 0 }}>{initials(e.name)}</span>;
}

function Trend({ value }) {
  if (value == null) return <span style={{ color: T.inkFaint }}>—</span>;
  if (value === 0) return <span style={{ color: T.inkMuted, fontWeight: 700 }}>Same</span>;
  const up = value > 0;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontWeight: 800, color: up ? "#2e7db5" : "#7A4F00" }}>
      {up ? <FiArrowUp size={13} /> : <FiArrowDown size={13} />}{Math.abs(value)} pts
    </span>
  );
}

function LastReport({ e }) {
  if (!e.lastReport) return <span style={{ color: "#7A4F00", fontWeight: 700 }}>Never visited</span>;
  return (
    <span>
      {formatDate(e.lastReport.date, { day: "numeric", month: "short", year: "2-digit" })}
      <span style={{ display: "block", fontSize: 11.5, color: e.needsVisit ? "#7A4F00" : T.inkMuted, fontWeight: e.needsVisit ? 700 : 400 }}>{plural(e.daysSinceReport, "day")} ago</span>
    </span>
  );
}

function SortHeader({ id, sort, onSort, children }) {
  const on = sort.key === id;
  return (
    <th aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => onSort(id)}>{children}{on ? (sort.desc ? <FiArrowDown size={12} /> : <FiArrowUp size={12} />) : null}</button>
    </th>
  );
}

// The educators this person reviews — a supervisor's own, every educator for an admin — as a table
// (1 Dec 2026): sortable, filtered by what needs doing, rows ticked to plan visits or regular
// visits for several at once; each row's regular visits set up or changed in place. Cards on phones
// (and by choice). "Regular visits" lists every schedule (the old Schedules tab).
export default function EducatorsTab() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const showRegular = params.get("view") === "regular";
  const { data = [], isLoading, isError, error } = useQaEducators();
  const { data: activeSchedules = [] } = useQaSchedules({ status: "active" });
  const wide = useIsWide(900);
  const [layout, setLayout] = useState(() => readLocal("view.qa-educators") || "table");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(() => (FILTERS.some((f) => f.key === params.get("show")) ? params.get("show") : "all"));
  const [sort, setSort] = useState({ key: "name", desc: false });
  const [picked, setPicked] = useState(new Set());
  const [planFor, setPlanFor] = useState(null);
  const [scheduleFor, setScheduleFor] = useState(null); // { teacherId } or { schedule }
  const [bulk, setBulk] = useState(null);

  const asTable = wide && layout === "table";
  const setView = (key) => { const next = new URLSearchParams(params); if (key === "regular") next.set("view", "regular"); else next.delete("view"); setParams(next); };
  const chooseLayout = (key) => { setLayout(key); writeLocal("view.qa-educators", key); };
  const onSort = (key) => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }));

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, data.filter(f.test).length])), [data]);
  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    const test = FILTERS.find((f) => f.key === filter)?.test || (() => true);
    const rows = data.filter((e) => test(e) && (!term || [e.name, e.email, e.supervisorName, ...e.hubs.map((h) => h.name)].some((x) => x?.toLowerCase().includes(term))));
    const by = SORTS[sort.key] || SORTS.name;
    return rows.sort((a, b) => (sort.desc ? -1 : 1) * by(a, b) || a.name.localeCompare(b.name));
  }, [data, search, filter, sort]);
  const chosen = data.filter((e) => picked.has(e.id));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShownPicked = list.length > 0 && list.every((e) => picked.has(e.id));
  const toggleAll = () => setPicked((s) => { const n = new Set(s); if (allShownPicked) list.forEach((e) => n.delete(e.id)); else list.forEach((e) => n.add(e.id)); return n; });

  const regularCell = (e) => (e.regular ? (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <span style={{ fontWeight: 700, color: T.ink }}>{FREQUENCY_LABEL[e.regular.frequency] || e.regular.frequency}</span>
      <button type="button" className="wb-btn wb-btn-quiet" style={{ height: 26, padding: "0 6px" }} onClick={() => setScheduleFor({ schedule: e.regular })} aria-label={`Change ${e.name}'s regular visits`}><FiEdit2 size={12} /></button>
    </span>
  ) : (
    <button type="button" className="wb-btn" style={{ height: 28 }} onClick={() => setScheduleFor({ teacherId: e.id })}><FiRepeat size={12} /> Set up</button>
  ));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <Segmented label="Educators or regular visits" value={showRegular ? "regular" : "educators"} onChange={setView}
          options={[{ key: "educators", label: "Educators", count: data.length }, { key: "regular", label: "Regular visits", count: activeSchedules.length }]} />
        {!showRegular && wide && (
          <Segmented label="Layout" value={layout} onChange={chooseLayout} options={[{ key: "table", label: <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiList size={13} /> Table</span> }, { key: "cards", label: <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiGrid size={13} /> Cards</span> }]} />
        )}
      </div>

      {showRegular ? <SchedulesTab /> : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Segmented label="Show" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ key: f.key, label: f.label, count: f.key === "all" ? null : counts[f.key] }))} />
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 360 }}>
              <FiSearch size={15} color={T.inkFaint} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email, hub or supervisor" aria-label="Search educators" style={{ ...input, paddingLeft: 34 }} />
            </div>
          </div>
          {isLoading && <p style={hint}>Loading…</p>}
          {isError && <p style={{ ...hint, color: "#B91C1C" }}>{error?.message || "Educators couldn't be loaded."}</p>}
          {!isLoading && data.length === 0 && (
            <section style={card}>
              <Empty title={user?.role === "supervisor" ? "No educators are assigned to you yet" : "No educators yet"}>
                {user?.role === "supervisor" ? "The admin assigns educators to a supervisor on the educator form." : "Add educators first (Educators)."}
              </Empty>
            </section>
          )}
          {!isLoading && data.length > 0 && list.length === 0 && <p style={hint}>No educator matches — try another search or filter.</p>}

          {list.length > 0 && asTable && (
            <section style={{ ...card, overflow: "hidden" }}>
              <div className="wb-scroll">
                <table className="wb-table">
                  <thead>
                    <tr>
                      <th style={{ width: 36 }}><input type="checkbox" checked={allShownPicked} onChange={toggleAll} aria-label="Tick every educator shown" /></th>
                      <SortHeader id="name" sort={sort} onSort={onSort}>Educator</SortHeader>
                      <th>Supervisor</th>
                      <SortHeader id="last" sort={sort} onSort={onSort}>Last report</SortHeader>
                      <SortHeader id="average" sort={sort} onSort={onSort}>Average</SortHeader>
                      <th>Trend</th>
                      <SortHeader id="next" sort={sort} onSort={onSort}>Next visit</SortHeader>
                      <th>Regular visits</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((e) => (
                      <tr key={e.id} style={picked.has(e.id) ? { background: "#F5F9FD" } : undefined}>
                        <td><input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} aria-label={`Tick ${e.name}`} /></td>
                        <td style={{ minWidth: 220 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <Avatar e={e} />
                            <div style={{ minWidth: 0 }}>
                              <Link to={educatorPagePath(user?.role, e.id)} style={{ fontWeight: 800, color: T.ink, textDecoration: "none" }}>{e.name}</Link>
                              {e.due > 0 && <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 800, padding: "1px 7px", borderRadius: 999, background: "#feb139", color: "#1a3550" }}>{e.due} due</span>}
                              <div style={{ fontSize: 11.5, color: T.inkMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 260 }}>{e.hubs.length ? e.hubs.map((h) => h.name).join(", ") : e.email || "No hub yet"}</div>
                            </div>
                          </div>
                        </td>
                        <td>{e.supervisorName || <span style={{ color: "#7A4F00", fontWeight: 700 }}>None</span>}</td>
                        <td><LastReport e={e} /></td>
                        <td>{e.reports ? <ScoreBadge score={e.averageScore} /> : <span style={{ color: T.inkFaint }}>—</span>}</td>
                        <td><Trend value={e.trend} /></td>
                        <td>{e.nextVisit ? <span style={{ display: "inline-flex", flexDirection: "column", gap: 3 }}>{formatDate(e.nextVisit.date, { day: "numeric", month: "short" })}<VisitTypePill type={e.nextVisit.visitType} /></span> : <span style={{ color: T.inkFaint }}>None planned</span>}</td>
                        <td>{regularCell(e)}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <button type="button" className="wb-btn" onClick={() => setPlanFor(e.id)}><FiPlus size={13} /> Plan</button>{" "}
                          <Link to={educatorPagePath(user?.role, e.id)} className="wb-btn wb-btn-quiet" aria-label={`${e.name}'s reviews`}>Reviews <FiArrowRight size={13} /></Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {list.length > 0 && !asTable && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", gap: 14 }}>
              {list.map((e) => (
                <div key={e.id} style={{ ...card, padding: 16, display: "flex", flexDirection: "column", gap: 10, boxShadow: picked.has(e.id) ? "0 0 0 2px #25476a" : card.boxShadow }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <Avatar e={e} size={44} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</p>
                      <p style={{ margin: "2px 0 0", fontSize: 12, color: T.inkMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 4 }}>
                        {e.hubs.length ? <><FiMapPin size={11} />{e.hubs.map((h) => h.name).join(", ")}</> : "No hub yet"}
                      </p>
                    </div>
                    <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} aria-label={`Tick ${e.name}`} style={{ width: 20, height: 20, accentColor: "#25476a" }} />
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 12.5, color: T.inkMuted }}>
                    <span>Last report: <strong style={{ color: T.ink }}>{e.lastReport ? `${formatDate(e.lastReport.date, { day: "numeric", month: "short", year: "2-digit" })}` : "never"}</strong></span>
                    <span>Average: {e.reports ? <ScoreBadge score={e.averageScore} /> : "—"}</span>
                    <span>Trend: <Trend value={e.trend} /></span>
                  </div>
                  <div style={{ fontSize: 12.5, color: T.inkMuted, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <FiCalendar size={13} />
                    {e.nextVisit ? <>Next visit {formatDate(e.nextVisit.date)} <VisitTypePill type={e.nextVisit.visitType} /></> : e.needsVisit ? <strong style={{ color: "#7A4F00" }}>Needs a visit</strong> : "No visit planned"}
                    {e.due > 0 && <span style={{ fontSize: 11, fontWeight: 800, padding: "1px 7px", borderRadius: 999, background: "#feb139", color: "#1a3550" }}>{e.due} due</span>}
                  </div>
                  <div style={{ fontSize: 12.5, color: T.inkMuted, display: "flex", alignItems: "center", gap: 8 }}>Regular visits: {regularCell(e)}</div>
                  {user?.role !== "supervisor" && <p style={{ margin: 0, fontSize: 12, color: T.inkMuted }}>Supervisor: {e.supervisorName || <strong style={{ color: "#7A4F00" }}>none</strong>}</p>}
                  <div style={{ display: "flex", gap: 8, justifyContent: "space-between", flexWrap: "wrap", marginTop: "auto" }}>
                    <button type="button" className="ci-btn" onClick={() => setPlanFor(e.id)} style={btn("secondary", { size: "sm" })}><FiPlus size={13} /> Plan a visit</button>
                    <Link to={educatorPagePath(user?.role, e.id)} className="ci-btn" style={{ ...btn("primary", { size: "sm" }), textDecoration: "none" }}>Reviews <FiArrowRight size={13} /></Link>
                  </div>
                </div>
              ))}
            </div>
          )}

          <SelectionBar count={chosen.length} noun={chosen.length === 1 ? "educator ticked" : "educators ticked"} onClear={() => setPicked(new Set())}>
            <button type="button" className="wb-btn wb-btn-gold" onClick={() => setBulk({ mode: "visit" })}><FiPlus size={13} /> Plan visits</button>
            <button type="button" className="wb-btn" onClick={() => setBulk({ mode: "schedule" })}><FiRepeat size={13} /> Set regular visits</button>
          </SelectionBar>
        </>
      )}
      {planFor && <VisitDialog teacherId={planFor} onClose={() => setPlanFor(null)} />}
      {scheduleFor && <VisitDialog mode="schedule" schedule={scheduleFor.schedule} teacherId={scheduleFor.teacherId || ""} onClose={() => setScheduleFor(null)} />}
      {bulk && <BulkPlanDialog educators={chosen.slice(0, 100)} mode={bulk.mode} onClose={() => { setBulk(null); setPicked(new Set()); }} />}
    </div>
  );
}
