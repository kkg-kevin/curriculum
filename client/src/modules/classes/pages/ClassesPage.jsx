import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiBookOpen, FiChevronRight } from "react-icons/fi";
import { useAllLearningHubsQuery } from "../../learning-hubs/hooks/useLearningHub";
import { useAllClassesQuery } from "../hooks/useClasses";
import SchoolPickerCard from "../../learning-hubs/components/SchoolPickerCard";
import { PeopleList, PeopleTable, ViewSwitcher, cellStyle, mutedText, useViewMode } from "../../../components/ui/PeopleViews";

function HubAvatar({ hub, size = 38 }) {
  if (hub.photo) return <img src={hub.photo} alt="" style={{ width: size, height: size, borderRadius: Math.round(size * 0.27), objectFit: "cover", flexShrink: 0 }} />;
  return (
    <div aria-hidden="true" style={{ width: size, height: size, borderRadius: Math.round(size * 0.27), background: "linear-gradient(135deg, #1a3550, #25476a)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: Math.round(size * 0.4), fontWeight: 800, color: "#fff", flexShrink: 0 }}>
      {hub.name?.[0]?.toUpperCase() || "S"}
    </div>
  );
}

const countyOf = (hub) => (hub.address?.county ? `${hub.address.county} County` : null);

// List view of the hub picker: one row per hub with its class counts.
function HubListRow({ hub, total, active, onOpen }) {
  const [hovered, setHovered] = useState(false);
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "12px 16px", borderBottom: "1px solid #F3F4F6", backgroundColor: hovered ? "#FAFCFE" : "#fff", cursor: "pointer" }}>
      <HubAvatar hub={hub} />
      <div style={{ flex: "2 1 220px", minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: hovered ? "#25476a" : "#111827", overflowWrap: "anywhere" }}>{hub.name}</div>
        <div style={{ fontSize: 12, color: "#9CA3AF", marginTop: 2 }}>{countyOf(hub) || "No location set"}</div>
      </div>
      <div style={{ flex: "1 1 160px", fontSize: 13, color: total ? "#374151" : "#9CA3AF" }}>
        <strong style={{ color: total ? "#25476a" : "#9CA3AF" }}>{total}</strong> {total === 1 ? "class" : "classes"}{total > 0 ? ` · ${active} active` : ""}
      </div>
      <FiChevronRight size={16} color="#38aae1" />
    </div>
  );
}

const hubColumns = [
  { key: "name", label: "Learning hub", sortValue: (r) => (r.hub.name || "").toLowerCase() },
  { key: "county", label: "County", sortValue: (r) => r.hub.address?.county || "" },
  { key: "classes", label: "Classes", sortValue: (r) => r.total, align: "right" },
  { key: "active", label: "Active", sortValue: (r) => r.active, align: "right" },
  { key: "open", label: "", width: 44 },
];

function SkeletonCard() {
  return (
    <div style={{ backgroundColor: "#fff", borderRadius: 16, boxShadow: "0 1px 4px rgba(0,0,0,0.06)", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <div style={{ width: 46, height: 46, borderRadius: 12, backgroundColor: "#F3F4F6" }} />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ height: 15, width: "55%", backgroundColor: "#F3F4F6", borderRadius: 5 }} />
          <div style={{ height: 11, width: "35%", backgroundColor: "#F3F4F6", borderRadius: 5 }} />
        </div>
      </div>
      <div style={{ height: 62, backgroundColor: "#F9FAFB", borderRadius: 12 }} />
    </div>
  );
}

export default function ClassesPage() {
  const navigate = useNavigate();
  // Cards / List / Table, remembered per page in this browser (like the learner list).
  const [view, setView] = useViewMode("class-hubs");
  const { data: schoolsData, isLoading: schoolsLoading } = useAllLearningHubsQuery();
  const { data: classesData, isLoading: classesLoading } = useAllClassesQuery();

  const schools = schoolsData?.data || [];
  const classes = classesData?.data || [];

  const classesBySchool = useMemo(() => {
    const map = {};
    for (const c of classes) {
      if (!map[c.schoolId]) map[c.schoolId] = [];
      map[c.schoolId].push(c);
    }
    return map;
  }, [classes]);

  const isLoading = schoolsLoading || classesLoading;
  const hubRows = schools.map((hub) => {
    const hubClasses = classesBySchool[hub.id] || [];
    return { hub, total: hubClasses.length, active: hubClasses.filter((c) => c.status === "active").length };
  });
  const openHub = (id) => navigate(`/classes/school/${id}`);

  return (
    <div style={{ fontFamily: "Inter, sans-serif" }}>
      <div style={{ background: "linear-gradient(135deg, #1a3550 0%, #25476a 40%, #2e7db5 75%, #38aae1 100%)", borderRadius: "20px", padding: "28px 32px", marginBottom: "20px", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", top: "-40px", right: "-40px", width: "180px", height: "180px", borderRadius: "50%", backgroundColor: "rgba(255,255,255,0.05)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", bottom: "-20px", right: "120px", width: "100px", height: "100px", borderRadius: "50%", backgroundColor: "rgba(255,255,255,0.06)", pointerEvents: "none" }} />
        <div style={{ position: "relative" }}>
          <h1 style={{ margin: "0 0 6px 0", fontSize: "24px", fontWeight: "900", color: "#ffffff", letterSpacing: "-0.4px", lineHeight: 1.2 }}>
            Classes
          </h1>
          <p style={{ margin: 0, fontSize: "13px", color: "rgba(255,255,255,0.72)", lineHeight: "1.5", maxWidth: "560px" }}>
            Pick a school to manage its classes. Set up the academic year, view rosters, and assign class teachers.
          </p>
        </div>
      </div>

      {!isLoading && schools.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, color: "#9CA3AF", marginRight: "auto" }}>{schools.length} learning hub{schools.length !== 1 ? "s" : ""}</span>
          <ViewSwitcher value={view} onChange={setView} />
        </div>
      )}

      {isLoading ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 16 }}>
          {[1, 2, 3].map((n) => <SkeletonCard key={n} />)}
        </div>
      ) : schools.length === 0 ? (
        <div style={{ textAlign: "center", padding: "60px 20px", backgroundColor: "#fff", borderRadius: 16, border: "1.5px solid #E5E7EB" }}>
          <p style={{ fontSize: 15, fontWeight: 600, color: "#374151", marginBottom: 6 }}>No schools found</p>
          <p style={{ fontSize: 13, color: "#9CA3AF" }}>Add a school first, then set up its classes here.</p>
        </div>
      ) : view === "list" ? (
        <PeopleList>
          {hubRows.map(({ hub, total, active }) => (
            <HubListRow key={hub.id} hub={hub} total={total} active={active} onOpen={() => openHub(hub.id)} />
          ))}
        </PeopleList>
      ) : view === "table" ? (
        <PeopleTable
          columns={hubColumns}
          rows={hubRows}
          renderRow={({ hub, total, active }) => (
            <tr key={hub.id}>
              <td style={{ ...cellStyle, minWidth: 200 }}>
                <button type="button" onClick={() => openHub(hub.id)} style={{ all: "unset", cursor: "pointer", display: "flex", alignItems: "center", gap: 10 }}>
                  <HubAvatar hub={hub} size={30} />
                  <span style={{ fontWeight: 700, color: "#111827", overflowWrap: "anywhere" }}>{hub.name}</span>
                </button>
              </td>
              <td style={cellStyle}>{hub.address?.county || <span style={mutedText}>—</span>}</td>
              <td style={{ ...cellStyle, textAlign: "right" }}>{total}</td>
              <td style={{ ...cellStyle, textAlign: "right" }}>{total ? active : <span style={mutedText}>—</span>}</td>
              <td style={{ ...cellStyle, width: 44 }}>
                <button type="button" onClick={() => openHub(hub.id)} title={`Open ${hub.name}`} aria-label={`Open ${hub.name}`}
                  style={{ all: "unset", cursor: "pointer", display: "flex", padding: 6, color: "#38aae1" }}>
                  <FiChevronRight size={16} />
                </button>
              </td>
            </tr>
          )}
        />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 16 }}>
          {schools.map((school) => {
            const schoolClasses = classesBySchool[school.id] || [];
            const activeCount = schoolClasses.filter((c) => c.status === "active").length;
            return (
              <SchoolPickerCard
                key={school.id}
                school={school}
                icon={<FiBookOpen size={22} strokeWidth={1.8} color="#25476a" />}
                count={schoolClasses.length}
                countLabel={schoolClasses.length === 1 ? "class" : "classes"}
                subStat={schoolClasses.length > 0 ? `${activeCount} active` : null}
                onClick={() => navigate(`/classes/school/${school.id}`)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
