import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { FiBookOpen, FiEdit2, FiEye, FiMoreVertical, FiTrash2, FiUserCheck, FiUsers } from "react-icons/fi";
import { useDeleteClass, useUpdateClass, useClassCourseTeachers } from "../hooks/useClasses";
import { classApi } from "../services/classApi";
import { useCurriculumCurrentCourses } from "../../curriculum/hooks/useCurriculumVersion";
import { useAuth } from "../../../context/AuthContext";
import { classPath } from "../../../routes/portalPaths";
import ConfirmDialog from "../../curriculum/components/ConfirmDialog";
import { formatClassName } from "../utils/classDisplay";
import ClassRunBadge from "./ClassRun";
import { cellStyle, mutedText } from "../../../components/ui/PeopleViews";

const ACCENT    = "#25476a";
const GRAD_FROM = "#feb139";
const GRAD_TO   = "#f59e0b";

const STATUS_STYLES = {
  active:   { bg: "#e8f5fb", color: "#25476a", border: "#a8d5ee" },
  inactive: { bg: "#F9FAFB", color: "#6B7280", border: "#E5E7EB" },
};

function StatusBadge({ status }) {
  const s = STATUS_STYLES[status] || STATUS_STYLES.inactive;
  return (
    <span style={{ padding: "2px 9px", borderRadius: "20px", fontSize: "11px", fontWeight: "700", backgroundColor: s.bg, color: s.color, border: `1px solid ${s.border}` }}>
      {status === "active" ? "Active" : "Inactive"}
    </span>
  );
}

function MenuButton({ icon, label, onClick, danger = false }) {
  const [hov, setHov] = useState(false);
  return (
    <button type="button" onClick={onClick} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: "8px 10px", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 500, fontFamily: "Inter, sans-serif", cursor: "pointer", textAlign: "left", transition: "background-color 0.12s", backgroundColor: hov ? (danger ? "#FFF5F5" : "#F3F4F6") : "transparent", color: danger ? "#EF4444" : (hov ? ACCENT : "#374151") }}>
      <span style={{ display: "flex", alignItems: "center", flexShrink: 0, opacity: 0.85 }}>{icon}</span>
      {label}
    </button>
  );
}

// How many courses and educators a class has (each class asks for its own).
function useClassCounts(cls) {
  const { data: courses } = useCurriculumCurrentCourses(cls.curriculumId, cls.gradeId);
  const courseCount = courses?.length ?? 0;
  // Educators are now assigned per course, not per class — count of distinct educators across
  // every course-educator link in this class, replacing the old single classTeacherId display.
  const { data: courseTeacherLinks = [] } = useClassCourseTeachers(cls.id);
  const educatorCount = new Set(courseTeacherLinks.map((l) => l.teacherId)).size;
  return { courseCount, educatorCount };
}

// The ⋮ menu and its delete check, the same in every look (card, list row, table row).
// `onBusy(true)` while the class is being deleted, so the look can fade.
export function ClassActions({ cls, onBusy }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { mutate: deleteClass, isPending: isDeleting } = useDeleteClass();
  const { mutate: updateClass } = useUpdateClass();
  const [menuOpen, setMenuOpen]       = useState(false);
  const [menuPos, setMenuPos]         = useState({ top: 0, right: 0 });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const triggerRef  = useRef(null);
  const dropdownRef = useRef(null);
  useEffect(() => { onBusy?.(isDeleting); }, [isDeleting, onBusy]);

  const openMenu = () => {
    const rect = triggerRef.current.getBoundingClientRect();
    setMenuPos({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e) => {
      if (!triggerRef.current?.contains(e.target) && !dropdownRef.current?.contains(e.target))
        setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [menuOpen]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => menuOpen ? setMenuOpen(false) : openMenu()}
        title="More options"
        aria-label={`More options for ${formatClassName(cls)}`}
        style={{ width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: menuOpen ? "#FFF7ED" : "transparent", border: `1.5px solid ${menuOpen ? "#FED7AA" : "transparent"}`, borderRadius: 8, cursor: "pointer", color: menuOpen ? ACCENT : "#9CA3AF", transition: "all 0.15s", flexShrink: 0 }}
      >
        <FiMoreVertical size={14} strokeWidth={2} />
      </button>

      {menuOpen && createPortal(
        <div ref={dropdownRef} style={{ position: "fixed", top: menuPos.top, right: menuPos.right, backgroundColor: "#ffffff", border: "1px solid #E5E7EB", borderRadius: 14, boxShadow: "0 8px 28px rgba(0,0,0,0.12)", zIndex: 9999, minWidth: 192, overflow: "hidden", padding: 6 }}>
          <div style={{ padding: "8px 10px 10px", borderBottom: "1px solid #F3F4F6", marginBottom: 4 }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: "#111827" }}>{formatClassName(cls)}</p>
            <p style={{ margin: "1px 0 0", fontSize: 11, color: "#9CA3AF" }}>{cls.academicYear}</p>
          </div>
          {[
            { label: "View", path: classPath(user?.role, cls.id, "view"), icon: <FiEye size={14} strokeWidth={2} /> },
            { label: "Edit", path: classPath(user?.role, cls.id, "edit"), icon: <FiEdit2 size={14} strokeWidth={2} /> },
          ].map(({ label, path, icon }) => (
            <MenuButton key={path} icon={icon} label={label} onClick={() => { setMenuOpen(false); navigate(path); }} />
          ))}
          <div style={{ height: 1, backgroundColor: "#F3F4F6", margin: "4px 0" }} />
          <MenuButton
            icon={<FiTrash2 size={14} strokeWidth={2} />}
            label="Delete" onClick={() => { setMenuOpen(false); setConfirmOpen(true); }} danger
          />
        </div>,
        document.body
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        title="Delete Class"
        message={`"${formatClassName(cls)} · ${cls.academicYear}" will be permanently deleted.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => { setConfirmOpen(false); deleteClass(cls.id); }}
        usageCheck={() => classApi.checkRemove(cls.id)}
        onAlternative={cls.status === "active" ? () => { setConfirmOpen(false); updateClass({ id: cls.id, data: { status: "inactive" } }); } : undefined}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}

function ClassTag({ tag }) {
  if (!tag) return null;
  return <span style={{ marginLeft: 6, padding: "1px 7px", borderRadius: 20, fontSize: 11, fontWeight: 700, backgroundColor: "#e8f5fb", color: "#25476a", border: "1px solid #a8d5ee" }}>{tag}</span>;
}

function ClassIcon({ size = 44 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: Math.round(size * 0.27), background: `linear-gradient(135deg, ${GRAD_FROM}, ${GRAD_TO})`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#fff" }}>
      <FiBookOpen size={Math.round(size * 0.45)} strokeWidth={1.8} />
    </div>
  );
}

function LearnersLine({ cls }) {
  const n = cls.learnerCount ?? 0;
  return (
    <span>
      {n} learner{n !== 1 ? "s" : ""}
      {cls.capacity ? (
        <span style={{ color: n >= cls.capacity ? "#EF4444" : "#9CA3AF" }}>
          {" "}· {cls.capacity} capacity
        </span>
      ) : null}
    </span>
  );
}

export function ClassCard({ cls }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [hovered, setHovered]   = useState(false);
  const [isDeleting, setBusy]   = useState(false);
  const { courseCount, educatorCount } = useClassCounts(cls);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ backgroundColor: "#ffffff", borderRadius: 16, boxShadow: hovered ? "0 8px 24px rgba(234,88,12,0.10), 0 2px 6px rgba(0,0,0,0.05)" : "0 1px 4px rgba(0,0,0,0.06)", display: "flex", flexDirection: "column", overflow: "hidden", transition: "box-shadow 0.2s, transform 0.2s", transform: hovered ? "translateY(-2px)" : "translateY(0)", opacity: isDeleting ? 0.5 : 1, pointerEvents: isDeleting ? "none" : "auto" }}
    >
      <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12, flex: 1 }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <ClassIcon />
            <div style={{ minWidth: 0 }}>
              <h3
                onClick={() => navigate(classPath(user?.role, cls.id, "view"))}
                style={{ margin: "0 0 2px", fontSize: 15, fontWeight: 700, color: hovered ? ACCENT : "#111827", cursor: "pointer", transition: "color 0.15s" }}
              >
                {formatClassName(cls)}
              </h3>
              <p style={{ margin: 0, fontSize: 12, color: "#9CA3AF" }}>
                {cls.academicYear}
                <ClassTag tag={cls.tag} />
              </p>
              {/* Which run of a bootcamp this class is, and where it stands (26 Nov 2026). */}
              <ClassRunBadge cls={cls} style={{ marginTop: 4 }} />
            </div>
          </div>
          <ClassActions cls={cls} onBusy={setBusy} />
        </div>

        {/* Details */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid #F3F4F6", paddingTop: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#6B7280" }}>
            <FiUserCheck size={14} strokeWidth={2} color="#6B7280" />
            {educatorCount > 0
              ? `${educatorCount} educator${educatorCount !== 1 ? "s" : ""} assigned`
              : <span style={{ color: "#D1D5DB", fontStyle: "italic" }}>No educators assigned</span>}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#6B7280" }}>
            <FiUsers size={14} strokeWidth={2} color="#6B7280" />
            <LearnersLine cls={cls} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#6B7280" }}>
            <FiBookOpen size={14} strokeWidth={2} color="#6B7280" />
            <span>{courseCount} course{courseCount !== 1 ? "s" : ""}</span>
          </div>
        </div>

        <div style={{ marginTop: "auto" }}>
          <StatusBadge status={cls.status} />
        </div>
      </div>
    </div>
  );
}

// List view: one row per class (streams of a grade each get their own row).
export function ClassListRow({ cls }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [hovered, setHovered] = useState(false);
  const [busy, setBusy] = useState(false);
  const { courseCount, educatorCount } = useClassCounts(cls);
  return (
    <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "12px 16px", borderBottom: "1px solid #F3F4F6", backgroundColor: hovered ? "#FAFCFE" : "#fff", opacity: busy ? 0.5 : 1, pointerEvents: busy ? "none" : "auto" }}>
      <ClassIcon size={38} />
      <div style={{ flex: "2 1 220px", minWidth: 0 }}>
        <button type="button" onClick={() => navigate(classPath(user?.role, cls.id, "view"))}
          style={{ all: "unset", cursor: "pointer", fontSize: 14, fontWeight: 700, color: hovered ? ACCENT : "#111827", overflowWrap: "anywhere" }}>
          {formatClassName(cls)}
        </button>
        <div style={{ fontSize: 12, color: "#9CA3AF", marginTop: 2 }}>{cls.academicYear}<ClassTag tag={cls.tag} /></div>
        {cls.bootcampRun && <div style={{ marginTop: 4 }}><ClassRunBadge cls={cls} /></div>}
      </div>
      <div style={{ flex: "1.4 1 240px", minWidth: 0, display: "flex", gap: "4px 16px", flexWrap: "wrap", fontSize: 13, color: "#6B7280" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><FiUsers size={14} /> <LearnersLine cls={cls} /></span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><FiUserCheck size={14} /> {educatorCount > 0 ? `${educatorCount} educator${educatorCount !== 1 ? "s" : ""}` : <span style={{ color: "#D1D5DB", fontStyle: "italic" }}>No educators</span>}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><FiBookOpen size={14} /> {courseCount} course{courseCount !== 1 ? "s" : ""}</span>
      </div>
      <StatusBadge status={cls.status} />
      <ClassActions cls={cls} onBusy={setBusy} />
    </div>
  );
}

// Table view's columns (PeopleTable). Educators and courses are counted per class as it
// loads, so those two don't sort.
export function classTableColumns() {
  return [
    { key: "name", label: "Class", sortValue: (c) => formatClassName(c).toLowerCase() },
    { key: "year", label: "Year", sortValue: (c) => c.academicYear || "" },
    { key: "learners", label: "Learners", sortValue: (c) => c.learnerCount ?? 0, align: "right" },
    { key: "capacity", label: "Capacity", sortValue: (c) => c.capacity || null, align: "right" },
    { key: "educators", label: "Educators", align: "right" },
    { key: "courses", label: "Courses", align: "right" },
    { key: "status", label: "Status", sortValue: (c) => c.status || "" },
    { key: "actions", label: "", width: 44 },
  ];
}

export function ClassTableRow({ cls }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const { courseCount, educatorCount } = useClassCounts(cls);
  const learners = cls.learnerCount ?? 0;
  const full = cls.capacity && learners >= cls.capacity;
  return (
    <tr style={{ opacity: busy ? 0.5 : 1 }}>
      <td style={{ ...cellStyle, minWidth: 220 }}>
        <button type="button" onClick={() => navigate(classPath(user?.role, cls.id, "view"))}
          style={{ all: "unset", cursor: "pointer", fontWeight: 700, color: "#111827", overflowWrap: "anywhere" }}>
          {formatClassName(cls)}
        </button>
        <ClassTag tag={cls.tag} />
        {cls.bootcampRun && <div style={{ marginTop: 4 }}><ClassRunBadge cls={cls} /></div>}
      </td>
      <td style={{ ...cellStyle, whiteSpace: "nowrap" }}>{cls.academicYear || <span style={mutedText}>—</span>}</td>
      <td style={{ ...cellStyle, textAlign: "right", color: full ? "#EF4444" : cellStyle.color }}>{learners}</td>
      <td style={{ ...cellStyle, textAlign: "right" }}>{cls.capacity || <span style={mutedText}>—</span>}</td>
      <td style={{ ...cellStyle, textAlign: "right" }}>{educatorCount || <span style={mutedText}>None</span>}</td>
      <td style={{ ...cellStyle, textAlign: "right" }}>{courseCount}</td>
      <td style={cellStyle}><StatusBadge status={cls.status} /></td>
      <td style={{ ...cellStyle, width: 44 }}><ClassActions cls={cls} onBusy={setBusy} /></td>
    </tr>
  );
}
