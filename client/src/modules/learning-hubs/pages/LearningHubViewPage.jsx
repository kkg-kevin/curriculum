import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AccessTime as AccessTimeIcon, BorderColor as BorderColorIcon, Business as BusinessIcon, CalendarToday as CalendarTodayIcon, Chair as ChairIcon, Coffee as CoffeeIcon, Email as EmailIcon, EventSeat as EventSeatIcon, LocalParking as LocalParkingIcon, LocationOn as LocationOnIcon, LocalOffer as LocalOfferIcon, MeetingRoom as MeetingRoomIcon, Park as ParkIcon, PeopleAlt as PeopleAltIcon, Person as PersonIcon, Phone as PhoneIcon, Power as PowerIcon, Restaurant as RestaurantIcon, School as SchoolIcon, Videocam as VideocamIcon, Wc as WcIcon, Wifi as WifiIcon, WarningAmber as WarningAmberIcon } from "@mui/icons-material";
import { useLearningHubQuery, useLearningHubCurriculaQuery, useUpdateLearningHubStatus, useHubTeachersQuery, useAllLearningHubsQuery } from "../hooks/useLearningHub";
import { useCurriculumQuery } from "../../curriculum/hooks/useCurriculum";
import { classApi } from "../../classes/services/classApi";
import { learnerApi } from "../../learners/services/learnerApi";
import { LEARNING_HUB_TYPES, AMENITY_OPTIONS, PRICING_MODELS } from "../schemas/learningHub.schema";
import ConfirmDialog from "../../curriculum/components/ConfirmDialog";
import RichContent, { isEmptyHtml } from "../../courses/components/RichContent";
import HubFinanceTab from "../../hub-visits/components/HubFinanceTab";
import { usePermissions } from "../../../hooks/usePermissions";
import RecordStamp from "../../activity/components/RecordStamp";
import LinkedExpenses from "../../expenses/components/LinkedExpenses";
import ProfitCard from "../../profit-loss/components/ProfitCard";
import RemovePersonDialog from "../../removals/components/RemovePersonDialog";

const TEAL = "#38aae1";

function Section({ title, count, children }) {
  return (
    <div style={{ backgroundColor: "#ffffff", borderRadius: "16px", border: "1.5px solid #E5E7EB", overflow: "hidden" }}>
      <div style={{ padding: "16px 20px", borderBottom: "1px solid #F3F4F6", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h2 style={{ margin: 0, fontSize: "11px", fontWeight: "700", color: "#38aae1", textTransform: "uppercase", letterSpacing: "0.07em" }}>{title}</h2>
        {count !== undefined && (
          <span style={{ padding: "2px 9px", borderRadius: "20px", fontSize: "11px", fontWeight: "700", backgroundColor: "#e8f5fb", color: "#38aae1", border: "1px solid #a8d5ee" }}>
            {count}
          </span>
        )}
      </div>
      <div style={{ padding: "20px" }}>{children}</div>
    </div>
  );
}

function DetailRow({ icon, label, value }) {
  if (!value) return null;
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
      <span style={{ color: "#9CA3AF", flexShrink: 0, marginTop: "1px" }}>{icon}</span>
      <div>
        <p style={{ margin: "0 0 1px 0", fontSize: "11px", fontWeight: "600", color: "#9CA3AF", textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</p>
        <p style={{ margin: 0, fontSize: "14px", color: "#111827" }}>{value}</p>
      </div>
    </div>
  );
}

function EmptyList({ icon, text }) {
  return (
    <div style={{ textAlign: "center", padding: "24px 0", color: "#9CA3AF" }}>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: "8px" }}>{icon}</div>
      <p style={{ margin: 0, fontSize: "13px" }}>{text}</p>
    </div>
  );
}

function AmenityIcon({ name }) {
  const iconMap = {
    wifi: WifiIcon,
    power: PowerIcon,
    eventSeat: EventSeatIcon,
    chair: ChairIcon,
    borderColor: BorderColorIcon,
    videocam: VideocamIcon,
    localParking: LocalParkingIcon,
    wc: WcIcon,
    restaurant: RestaurantIcon,
    coffee: CoffeeIcon,
    meetingRoom: MeetingRoomIcon,
    park: ParkIcon,
  };
  const Icon = iconMap[name];
  return Icon ? <Icon fontSize="small" /> : null;
}

function curriculumRoleLabel(role) {
  if (role === "core") return "Core";
  if (role === "complementary") return "Complementary";
  if (role === "substitutional") return "Substitutional";
  return role || "Curriculum";
}

function curriculumRoleDescription(link) {
  if (!link) return "";
  if (link.role === "complementary") {
    return "Runs alongside the core curriculum when active.";
  }
  if (link.role === "substitutional") {
    return "Temporarily replaces the core curriculum while active.";
  }
  return "Primary curriculum for this hub.";
}

function badgeStyle(kind) {
  if (kind === "active") return { bg: "#e8f5fb", color: "#25476a", border: "#a8d5ee" };
  if (kind === "completed") return { bg: "#eef2ff", color: "#4338ca", border: "#c7d2fe" };
  return { bg: "#F9FAFB", color: "#6B7280", border: "#E5E7EB" };
}

function computeRunningCurricula(links, fallbackCurriculum) {
  const normalized = Array.isArray(links) ? links : [];
  const core = normalized.find((link) => link.slot === "core") || (fallbackCurriculum ? {
    slot: "core",
    role: "core",
    status: "active",
    curriculumId: fallbackCurriculum.id,
    curriculum: fallbackCurriculum,
  } : null);
  const secondary = normalized.find((link) => link.slot === "secondary") || null;

  if (secondary?.status === "active" && secondary.role === "substitutional") {
    return [secondary];
  }

  const result = [];
  if ((core?.status || "active") === "active" && core?.curriculum) {
    result.push(core);
  }
  if (secondary?.status === "active" && secondary.role === "complementary" && secondary.curriculum) {
    result.push(secondary);
  }
  return result;
}

export default function LearningHubViewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  // Staff see what their role allows: an Account Manager / Training Lead can view every hub but
  // change none, and only opens the records (educators, classes, learners…) their role covers.
  const { can } = usePermissions();
  const canEdit = can("learning-hubs", "edit");
  const canDelete = can("learning-hubs", "delete");
  const canSeeFinance = can("hub-visits", "view") || can("billing", "view");
  const openIf = (module, path) => (can(module, "view") ? () => navigate(path) : undefined);
  const { data: hub, isLoading, isError } = useLearningHubQuery(id);
  const { data: curriculum } = useCurriculumQuery(hub?.curriculumId);
  const { data: curriculumLinks = [] } = useLearningHubCurriculaQuery(id);
  const { mutate: updateHubStatus, isPending: statusPending } = useUpdateLearningHubStatus();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmStatusToggle, setConfirmStatusToggle] = useState(false);

  const isSchool = hub?.hubType === "school";

  // Teachers can be assigned to any hub type now — Classes stay school-type-only (a non-school
  // hub has no class concept), but Learners is fetched for every hub type: a non-school hub
  // needs its own roster too, both to show a Learners stat/section here and to feed the Finance
  // tab's "log a visit" learner picker (see hub-visits module).
  const { data: teachers = [] } = useHubTeachersQuery(id);
  const { data: classesData } = useQuery({
    queryKey: ["classes", "bySchool", id],
    queryFn:  () => classApi.getAll({ schoolId: id }),
    enabled:  !!id && isSchool,
  });
  const { data: learnersData } = useQuery({
    queryKey: ["learners", "bySchool", id],
    queryFn:  () => learnerApi.getAll({ schoolId: id }),
    enabled:  !!id,
  });
  const classes  = classesData?.data  || [];
  const learners = learnersData?.data || [];

  // "Branches": other hubs whose parentHubId points at this one — its own admin login can
  // switch into and operate them (see useSchoolPortalScope.js). If this hub is itself a branch,
  // show the parent it belongs to instead.
  const { data: branchesData } = useAllLearningHubsQuery({ parentHubId: id, includeDrafts: true });
  const branchHubs = branchesData?.data || [];
  const { data: parentHub } = useLearningHubQuery(hub?.parentHubId);

  if (isLoading) {
    return <div style={{ fontFamily: "Inter, sans-serif", display: "flex", alignItems: "center", justifyContent: "center", minHeight: "200px", color: "#9CA3AF", fontSize: "14px" }}>Loading learning hub…</div>;
  }
  if (isError || !hub) {
    return <div style={{ fontFamily: "Inter, sans-serif", padding: "20px 24px", backgroundColor: "#FFF5F5", border: "1px solid #FECACA", borderRadius: "12px", color: "#EF4444", fontSize: "14px", display: "flex", alignItems: "center", gap: 8 }}><WarningAmberIcon fontSize="small" /> Learning hub not found.</div>;
  }

  const typeLabel = LEARNING_HUB_TYPES.find((t) => t.value === hub.hubType)?.label || hub.hubType;
  const runningCurricula = computeRunningCurricula(curriculumLinks, curriculum);
  const address = [hub.address?.street, hub.address?.city, hub.address?.county ? `${hub.address.county} County` : null]
    .filter(Boolean).join(", ");
  const statusStyle = hub.status === "active"
    ? { bg: "#e8f5fb", color: "#25476a", border: "#a8d5ee" }
    : hub.status === "draft"
    ? { bg: "#fff8e6", color: "#b8860b", border: "#fcd97a" }
    : { bg: "#F9FAFB", color: "#6B7280", border: "#E5E7EB" };
  const statusLabel = hub.status === "active" ? "Active" : hub.status === "draft" ? "Draft" : hub.status === "removed" ? "Removed" : "Inactive";
  // Removed (modules/removals/): kept only for its invoices and other history — read only.
  const removed = hub.status === "removed";

  // A draft hub is promoted to active by editing it, not by this toggle — the toggle is only
  // meaningful once a hub is live. `deactivating` is the direction of the pending action.
  const canToggleStatus = hub.status === "active" || hub.status === "inactive";
  const deactivating = hub.status === "active";
  const branchCount = branchHubs.length;

  return (
    <div style={{ fontFamily: "Inter, sans-serif" }}>
      {/* Breadcrumb */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "16px" }}>
        <button type="button" onClick={() => navigate("/learning-hubs")} style={{ background: "none", border: "none", color: "#6B7280", fontSize: "13px", cursor: "pointer", fontFamily: "Inter, sans-serif", padding: 0 }}>
          Learning Hubs
        </button>
        <span style={{ color: "#D1D5DB", fontSize: "13px" }}>/</span>
        <span style={{ color: "#111827", fontSize: "13px", fontWeight: "500" }}>{hub.name}</span>
      </div>

      {/* Header */}
      <div style={{ background: "linear-gradient(135deg, #1a3550 0%, #25476a 40%, #2e7db5 75%, #38aae1 100%)", borderRadius: "20px", padding: "28px 32px", marginBottom: "20px", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", top: "-40px", right: "-40px", width: "180px", height: "180px", borderRadius: "50%", backgroundColor: "rgba(255,255,255,0.05)", pointerEvents: "none" }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "24px", position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", flexShrink: 0, overflow: "hidden" }}>
              {hub.photo ? (
                <img src={hub.photo} alt={hub.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : isSchool ? <SchoolIcon fontSize="large" /> : <LocationOnIcon fontSize="large" />}
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "4px" }}>
                <h1 style={{ margin: 0, fontSize: "22px", fontWeight: "900", color: "#ffffff" }}>{hub.name}</h1>
                <span style={{ padding: "2px 9px", borderRadius: "20px", fontSize: "11px", fontWeight: "700", backgroundColor: statusStyle.bg, color: statusStyle.color, border: `1px solid ${statusStyle.border}` }}>
                  {statusLabel}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: "13px", color: "rgba(255,255,255,0.72)" }}>
                {typeLabel}
                {hub.deliveryMode && hub.deliveryMode !== "in_person"
                  ? ` · ${hub.deliveryMode === "virtual" ? "Online" : "Hybrid"}`
                  : ""}
                {hub.code ? ` · ${hub.code}` : ""}
              </p>
            </div>
          </div>
          <div style={{ display: "flex", gap: "10px", flexShrink: 0, flexWrap: "wrap" }}>
            {canEdit && !removed && <button type="button" onClick={() => navigate(`/settings/learning-hubs/${id}/edit`)} style={{ padding: "10px 20px", backgroundColor: "rgba(255,255,255,0.15)", color: "#ffffff", border: "1.5px solid rgba(255,255,255,0.3)", borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
              Edit
            </button>}
            {canToggleStatus && canEdit && !removed && (
              <button
                type="button"
                onClick={() => setConfirmStatusToggle(true)}
                disabled={statusPending}
                style={{ padding: "10px 20px", backgroundColor: deactivating ? "rgba(239,68,68,0.18)" : "rgba(16,185,129,0.18)", color: deactivating ? "#FCA5A5" : "#A7F3D0", border: `1.5px solid ${deactivating ? "rgba(239,68,68,0.28)" : "rgba(16,185,129,0.28)"}`, borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: "Inter, sans-serif", cursor: statusPending ? "not-allowed" : "pointer" }}
              >
                {deactivating ? "Deactivate Hub" : "Activate Hub"}
              </button>
            )}
            {canDelete && !removed && <button type="button" onClick={() => setConfirmDelete(true)} style={{ padding: "10px 20px", backgroundColor: "rgba(239,68,68,0.2)", color: "#FCA5A5", border: "1.5px solid rgba(239,68,68,0.3)", borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
              Delete
            </button>}
          </div>
        </div>
      </div>
      {/* Who created it, who changed it last (admin side only — modules/activity). */}
      {removed && (
        <div role="status" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 16px", borderRadius: 14, background: "#F3F4F6", border: "1px solid #E5E7EB", color: "#374151", fontSize: 13.5, lineHeight: 1.5, margin: "12px 0" }}>
          <WarningAmberIcon fontSize="small" style={{ flexShrink: 0 }} />
          <div><strong>Removed{hub.removedAt ? ` on ${new Date(hub.removedAt).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric" })}` : ""}.</strong> This hub is kept only for its history — its invoices and receipts are still in Billing. It can't be changed.</div>
        </div>
      )}
      <RecordStamp type="learning_hubs" id={id} style={{ marginBottom: 20 }} />
      <ProfitCard type="hub" id={id} style={{ marginBottom: 20 }} />
      <LinkedExpenses type="hub" id={id} style={{ marginBottom: 20 }} />

      {/* Photo gallery */}
      {hub.photos?.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: hub.photos.length === 1 ? "1fr" : "2fr 1fr 1fr", gap: 10, marginBottom: 20 }}>
          {hub.photos.slice(0, 3).map((url, i) => (
            <div key={url + i} style={{ position: "relative", borderRadius: 14, overflow: "hidden", height: 180 }}>
              <img src={url} alt={`${hub.name} ${i + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              {i === 2 && hub.photos.length > 3 && (
                <div style={{ position: "absolute", inset: 0, backgroundColor: "rgba(17,24,39,0.55)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 16, fontWeight: 700 }}>
                  +{hub.photos.length - 3} more
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Description */}
      {/* Rich text from the hub form's editor. Hubs saved before the editor hold plain text —
          those keep their line breaks. An editor left empty still saves "<p></p>". */}
      {!isEmptyHtml(hub.description) && (
        <div style={{ backgroundColor: "#ffffff", borderRadius: 16, border: "1.5px solid #E5E7EB", padding: "18px 20px", marginBottom: 20, whiteSpace: /<[a-z][^>]*>/i.test(hub.description) ? undefined : "pre-line" }}>
          <RichContent html={hub.description} />
        </div>
      )}

      {/* Stats row — Teachers now attach to any hub type; Classes stays school-type-only (no
          class concept at a non-school hub), Learners now shows for every hub type */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 20 }}>
        {[
          { label: "Educators", value: teachers.length, icon: <PeopleAltIcon fontSize="small" />, bg: "#e8f5fb", color: "#25476a", border: "#a8d5ee" },
          ...(isSchool ? [{ label: "Classes", value: classes.length, icon: <SchoolIcon fontSize="small" />, bg: "#e8f5fb", color: "#38aae1", border: "#a8d5ee" }] : []),
          { label: "Learners", value: learners.length, icon: <PersonIcon fontSize="small" />, bg: "#d6edf8", color: "#25476a", border: "#b8d9ee" },
        ].map((s) => (
          <div key={s.label} style={{ backgroundColor: "#ffffff", borderRadius: 14, border: `1.5px solid ${s.border}`, padding: "14px 18px", display: "flex", alignItems: "center", gap: 12, boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: s.bg, display: "flex", alignItems: "center", justifyContent: "center", color: s.color, flexShrink: 0 }}>{s.icon}</div>
            <div>
              <p style={{ margin: 0, fontSize: 22, fontWeight: 800, color: s.color, lineHeight: 1 }}>{s.value}</p>
              <p style={{ margin: "2px 0 0", fontSize: 11, fontWeight: 600, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: "0.05em" }}>{s.label}</p>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "16px", marginBottom: isSchool ? "16px" : 0 }}>
        <Section title="Learning Hub Details">
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <DetailRow icon={<LocalOfferIcon fontSize="small" />} label="Type" value={typeLabel} />
            {hub.deliveryMode && hub.deliveryMode !== "in_person" && (
              <DetailRow
                icon={<LocationOnIcon fontSize="small" />}
                label="Delivery"
                value={hub.deliveryMode === "virtual" ? "Online" : "Hybrid (in person + online)"}
              />
            )}
            {hub.code && <DetailRow icon={<span style={{ fontSize: 13, fontWeight: 700 }}>#</span>} label="Code" value={hub.code} />}
            {hub.deliveryMode !== "virtual" && (
              <DetailRow
                icon={<LocationOnIcon fontSize="small" />}
                label="Address" value={address || "Not provided"}
              />
            )}
            {hub.meetingLink && (
              <DetailRow
                icon={<LocationOnIcon fontSize="small" />}
                label="Joining link"
                value={
                  <a href={hub.meetingLink} target="_blank" rel="noopener noreferrer" style={{ color: "#38aae1", fontWeight: 600, textDecoration: "none" }}>
                    Open meeting link ↗
                  </a>
                }
              />
            )}
            {hub.mapLink && hub.deliveryMode !== "virtual" && (
              <DetailRow
                icon={<LocationOnIcon fontSize="small" />}
                label="Google Maps"
                value={
                  <a href={hub.mapLink} target="_blank" rel="noopener noreferrer" style={{ color: "#38aae1", fontWeight: 600, textDecoration: "none" }}>
                    View on Google Maps ↗
                  </a>
                }
              />
            )}
          </div>
        </Section>

        <Section title="Contact">
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <DetailRow icon={<PersonIcon fontSize="small" />} label="Contact Person" value={hub.contactPerson} />
            <DetailRow
              icon={<EmailIcon fontSize="small" />}
              label="Email" value={hub.email}
            />
            <DetailRow
              icon={<PhoneIcon fontSize="small" />}
              label="Phone" value={hub.phone}
            />
            <DetailRow icon={<PersonIcon fontSize="small" />} label="Account Manager" value={hub.accountManagerName} />
            <DetailRow icon={<PersonIcon fontSize="small" />} label="Training Lead" value={hub.trainingLeadName} />
            {!hub.contactPerson && !hub.email && !hub.phone && (
              <p style={{ margin: 0, fontSize: "13px", color: "#9CA3AF", textAlign: "center" }}>No contact details on file.</p>
            )}
          </div>
        </Section>


        <Section title="Curriculum Stack" count={curriculumLinks.length || (curriculum ? 1 : 0)}>
          {curriculumLinks.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {curriculumLinks.map((link) => {
                const s = badgeStyle(link.status);
                return (
                  <div
                    key={link.id || (link.slot + "-" + link.curriculumId)}
                    onClick={() => link.curriculum?.id && can("curriculum", "view") && navigate("/curriculum/" + link.curriculum.id + "/view")}
                    style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "14px 16px", borderRadius: "12px", backgroundColor: "#FAFBFF", border: "1px solid #E5E7EB", cursor: link.curriculum?.id ? "pointer" : "default" }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
                      <div>
                        <p style={{ margin: "0 0 2px", fontSize: "14px", fontWeight: "700", color: "#25476a" }}>
                          {link.curriculum?.name || "Curriculum not found"}
                        </p>
                        <p style={{ margin: 0, fontSize: "12px", color: "#6B7280" }}>
                          {link.curriculum?.framework || "Unknown framework"}
                          {link.curriculum?.academicYear ? (" · " + link.curriculum.academicYear) : ""}
                        </p>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: "6px" }}>
                        <span style={{ padding: "2px 9px", borderRadius: "20px", fontSize: "11px", fontWeight: "700", backgroundColor: "#e8f5fb", color: "#25476a", border: "1px solid #a8d5ee" }}>
                          {curriculumRoleLabel(link.role)}
                        </span>
                        <span style={{ padding: "2px 9px", borderRadius: "20px", fontSize: "11px", fontWeight: "700", backgroundColor: s.bg, color: s.color, border: "1px solid " + s.border }}>
                          {link.status}
                        </span>
                      </div>
                    </div>
                    <p style={{ margin: 0, fontSize: "12px", color: "#4B5563", lineHeight: 1.5 }}>
                      {curriculumRoleDescription(link)}
                    </p>
                  </div>
                );
              })}

              <div style={{ padding: "12px 14px", borderRadius: "12px", backgroundColor: "#f8fafc", border: "1px solid #e5e7eb" }}>
                <p style={{ margin: "0 0 6px", fontSize: "12px", fontWeight: "700", color: "#25476a", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                  Running now
                </p>
                {runningCurricula.length > 0 ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                    {runningCurricula.map((link) => (
                      <span key={link.id || (link.slot + "-" + link.curriculumId)} style={{ padding: "4px 10px", borderRadius: "20px", fontSize: "12px", fontWeight: "600", backgroundColor: "#e8f5fb", color: "#25476a", border: "1px solid #a8d5ee" }}>
                        {link.curriculum?.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: "13px", color: "#6B7280" }}>No curriculum is currently active for this hub.</p>
                )}
              </div>
            </div>
          ) : curriculum ? (
            <div
              onClick={openIf("curriculum", "/curriculum/" + curriculum.id + "/view")}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderRadius: "12px", backgroundColor: "#e8f5fb", border: "1px solid #a8d5ee", cursor: "pointer" }}
            >
              <div>
                <p style={{ margin: "0 0 2px", fontSize: "14px", fontWeight: "700", color: "#25476a" }}>{curriculum.name}</p>
                <p style={{ margin: 0, fontSize: "12px", color: "#6B7280" }}>{curriculum.framework} · {curriculum.academicYear}</p>
              </div>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" style={{ color: "#a8d5ee", flexShrink: 0 }}><path d="M9 18l6-6-6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", padding: "16px", textAlign: "center" }}>
              <p style={{ margin: 0, fontSize: "13px", color: "#9CA3AF" }}>No curriculum assigned to this learning hub yet.</p>
              {canEdit && <button type="button" onClick={() => navigate("/settings/learning-hubs/" + id + "/edit")} style={{ padding: "8px 18px", backgroundColor: "#feb139", color: "#25476a", border: "none", borderRadius: "8px", fontSize: "13px", fontWeight: "600", fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
                Assign Curriculum
              </button>}
            </div>
          )}
        </Section>

        <Section title="Record Info">
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <DetailRow
              icon={<CalendarTodayIcon fontSize="small" />}
              label="Created" value={new Date(hub.createdAt).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric" })}
            />
            <DetailRow
              icon={<CalendarTodayIcon fontSize="small" />}
              label="Last Updated" value={new Date(hub.updatedAt).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric" })}
            />
          </div>
        </Section>
      </div>

      {/* Amenities + Operating Hours */}
      {(hub.amenities?.length > 0 || !isSchool) && (
        <div style={{ display: "grid", gridTemplateColumns: !isSchool ? "1fr 1fr" : "1fr", gap: "16px", marginBottom: "16px" }}>
          {hub.amenities?.length > 0 && (
            <Section title="Amenities / Facilities">
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {hub.amenities.map((a) => {
                  const preset = AMENITY_OPTIONS.find((o) => o.value === a);
                  return (
                    <span key={a} style={{ display: "flex", alignItems: "center", gap: "6px", padding: "6px 12px", borderRadius: "20px", backgroundColor: "#e8f5fb", border: "1px solid #a8d5ee", fontSize: "12px", fontWeight: "600", color: "#25476a" }}>
                      {preset?.icon && <span style={{ display: "inline-flex", alignItems: "center" }}><AmenityIcon name={preset.icon} /></span>}
                      {preset?.label || a}
                    </span>
                  );
                })}
              </div>
            </Section>
          )}

          {!isSchool && (hub.operatingHours?.opensAt || hub.operatingHours?.days?.length > 0) && (
            <Section title="Operating Hours">
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <DetailRow
                  icon={<AccessTimeIcon fontSize="small" />}
                  label="Hours"
                  value={hub.operatingHours?.opensAt && hub.operatingHours?.closesAt ? `${hub.operatingHours.opensAt} – ${hub.operatingHours.closesAt}` : null}
                />
                {hub.operatingHours?.days?.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {hub.operatingHours.days.map((d) => (
                      <span key={d} style={{ padding: "3px 10px", borderRadius: "20px", fontSize: "11px", fontWeight: "700", backgroundColor: "#F9FAFB", color: "#374151", border: "1px solid #E5E7EB" }}>{d}</span>
                    ))}
                  </div>
                )}
              </div>
            </Section>
          )}
        </div>
      )}

      {/* Spaces, Capacity & Pricing — data capture only, no booking flow exists yet */}
      {!isSchool && hub.spaces?.length > 0 && (
        <div style={{ backgroundColor: "#ffffff", borderRadius: "16px", border: "1.5px solid #E5E7EB", overflow: "hidden", marginBottom: "16px" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid #F3F4F6" }}>
            <h2 style={{ margin: 0, fontSize: "11px", fontWeight: "700", color: "#38aae1", textTransform: "uppercase", letterSpacing: "0.07em" }}>Spaces, Capacity & Pricing</h2>
          </div>
          <div style={{ padding: "20px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "14px" }}>
            {hub.spaces.map((s, i) => (
              <div key={i} style={{ padding: "14px 16px", borderRadius: "12px", border: "1.5px solid #E5E7EB", backgroundColor: "#FAFBFF" }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "8px" }}>
                  <p style={{ margin: 0, fontSize: "14px", fontWeight: "700", color: "#111827" }}>{s.name}</p>
                  {s.reservable && (
                    <span style={{ padding: "2px 8px", borderRadius: "20px", fontSize: "10px", fontWeight: "700", backgroundColor: "#e8f5fb", color: "#25476a", border: "1px solid #a8d5ee" }}>Bookable</span>
                  )}
                </div>
                {(s.building || s.floor || s.room) && (
                  <p style={{ margin: "0 0 6px", fontSize: "12px", color: "#9CA3AF", display: "flex", alignItems: "center", gap: "6px" }}>
                    <LocationOnIcon fontSize="small" />
                    {[s.building, s.floor, s.room && `Room ${s.room}`].filter(Boolean).join(" · ")}
                  </p>
                )}
                <p style={{ margin: "0 0 10px", fontSize: "12px", color: "#9CA3AF", display: "flex", alignItems: "center", gap: "6px" }}>
                  <EventSeatIcon fontSize="small" />
                  {s.minCapacity}-{s.maxCapacity} learners · {PRICING_MODELS.find((p) => p.value === s.pricingModel)?.label || s.pricingModel}
                </p>
                <p style={{ margin: 0, fontSize: "15px", fontWeight: "800", color: "#25476a" }}>
                  {s.pricingModel === "free" ? "Free" : `KES ${s.rate}`}
                  {s.pricingModel !== "free" && <span style={{ fontSize: "12px", fontWeight: "500", color: "#9CA3AF" }}> {s.priceUnit}</span>}
                </p>
                {s.notes && <p style={{ margin: "8px 0 0", fontSize: "12px", color: "#6B7280" }}>{s.notes}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Finance — non-school hubs only (a school hub already bills its own learners' guardians
          directly via Billing, see billing.service.js). See hub-visit.service.js's header
          comment for why this is deliberately separate from Billing's own invoice-lifecycle UI.
          HubFinanceTab has no outer card of its own (it's also BillingPage.jsx's full-page view
          for this hub's own login) — wrapped in the same card shell every other section on this
          page uses, so it reads consistently here too.
          `readOnly` — logging visits, generating charges, and deleting a visit are the hub
          operator's own actions on their own space; the admin gets visibility into the revenue
          and visit log here, not control over them. */}
      {!isSchool && canSeeFinance && (
        <div style={{ backgroundColor: "#ffffff", borderRadius: "16px", border: "1.5px solid #E5E7EB", overflow: "hidden", marginBottom: "16px" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid #F3F4F6" }}>
            <h2 style={{ margin: 0, fontSize: "11px", fontWeight: "700", color: "#38aae1", textTransform: "uppercase", letterSpacing: "0.07em" }}>Finance</h2>
          </div>
          <div style={{ padding: "20px" }}>
            <HubFinanceTab hubId={id} learners={learners} spaces={hub.spaces || []} readOnly />
          </div>
        </div>
      )}

      {/* Branches — other hubs parented to this one, or (if this hub is itself a branch) the
          parent it belongs to. Only "school"-type hubs get their own login, so branch switching
          only ever matters for those; still shown for any hub type since parentHubId itself
          isn't type-restricted. */}
      {(branchHubs.length > 0 || hub.parentHubId) && (
        <div style={{ backgroundColor: "#ffffff", borderRadius: "16px", border: "1.5px solid #E5E7EB", overflow: "hidden", marginBottom: "16px" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid #F3F4F6", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h2 style={{ margin: 0, fontSize: "11px", fontWeight: "700", color: "#38aae1", textTransform: "uppercase", letterSpacing: "0.07em" }}>Branches</h2>
            {branchHubs.length > 0 && (
              <span style={{ padding: "2px 9px", borderRadius: "20px", fontSize: "11px", fontWeight: "700", backgroundColor: "#e8f5fb", color: "#38aae1", border: "1px solid #a8d5ee" }}>
                {branchHubs.length}
              </span>
            )}
          </div>
          <div style={{ padding: "20px" }}>
            {hub.parentHubId ? (
              <div
                onClick={() => navigate(`/learning-hubs/${hub.parentHubId}/view`)}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderRadius: "12px", backgroundColor: "#e8f5fb", border: "1px solid #a8d5ee", cursor: "pointer" }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <BusinessIcon fontSize="small" style={{ color: "#25476a" }} />
                  <div>
                    <p style={{ margin: "0 0 2px", fontSize: "12px", color: "#6B7280" }}>This hub is a branch of</p>
                    <p style={{ margin: 0, fontSize: "14px", fontWeight: "700", color: "#25476a" }}>{parentHub?.name || "…"}</p>
                  </div>
                </div>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" style={{ color: "#a8d5ee", flexShrink: 0 }}><path d="M9 18l6-6-6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {branchHubs.map((b) => (
                  <div key={b.id} onClick={() => navigate(`/learning-hubs/${b.id}/view`)}
                    style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 12px", borderRadius: 8, border: "1px solid #E5E7EB", cursor: "pointer", fontSize: 13, color: "#111827" }}>
                    <BusinessIcon fontSize="small" style={{ color: "#9CA3AF" }} />
                    {b.name}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Teachers attach to any hub type; Classes stays school-only (no class concept at a
          non-school hub); Learners now renders for every hub type. */}
      <div style={{ display: "grid", gridTemplateColumns: isSchool ? "1fr 1fr 1fr" : "1fr 1fr", gap: "16px" }}>
        <Section title="Educators" count={teachers.length}>
          {teachers.length === 0 ? (
            <EmptyList icon={<PeopleAltIcon fontSize="medium" />} text="No educators yet." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {teachers.slice(0, 5).map((t) => (
                <div key={t.id} onClick={openIf("teachers", `/teachers/${t.id}/view`)}
                  style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #E5E7EB", cursor: "pointer", fontSize: 13, color: "#111827" }}>
                  {t.firstName} {t.lastName}
                </div>
              ))}
              {teachers.length > 5 && (
                <button type="button" hidden={!can("teachers", "view")} onClick={() => navigate(`/teachers?schoolId=${id}`)} style={{ padding: "6px", background: "none", border: "none", color: TEAL, fontSize: 12, fontWeight: 600, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
                  View all {teachers.length} →
                </button>
              )}
            </div>
          )}
        </Section>

        {isSchool && (
        <>
        <Section title="Classes" count={classes.length}>
            {classes.length === 0 ? (
              <EmptyList icon={<SchoolIcon fontSize="medium" />} text="No classes yet." />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {classes.slice(0, 5).map((c) => (
                  <div key={c.id} onClick={openIf("classes", `/classes/${c.id}/view`)}
                    style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #E5E7EB", cursor: "pointer", fontSize: 13, color: "#111827" }}>
                    {c.gradeName}
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Learners" count={learners.length}>
            {learners.length === 0 ? (
              <EmptyList icon={<PersonIcon fontSize="medium" />} text="No learners yet." />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {learners.slice(0, 5).map((l) => (
                  <div key={l.id} onClick={openIf("learners", `/learners/${l.id}`)}
                    style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #E5E7EB", cursor: "pointer", fontSize: 13, color: "#111827" }}>
                    {l.firstName} {l.lastName}
                  </div>
                ))}
                {learners.length > 5 && (
                  <button type="button" hidden={!can("learners", "view")} onClick={() => navigate(`/learners?schoolId=${id}`)} style={{ padding: "6px", background: "none", border: "none", color: TEAL, fontSize: 12, fontWeight: 600, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
                    View all {learners.length} →
                  </button>
                )}
              </div>
            )}
          </Section>
        </>
        )}

        {!isSchool && (
          <Section title="Learners" count={learners.length}>
            {learners.length === 0 ? (
              <EmptyList icon={<PersonIcon fontSize="medium" />} text="No learners yet." />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {learners.slice(0, 5).map((l) => (
                  <div key={l.id} onClick={openIf("learners", `/learners/${l.id}`)}
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid #E5E7EB", cursor: "pointer", fontSize: 13, color: "#111827" }}>
                    <span>{l.firstName} {l.lastName}</span>
                    {l.spaceId && (
                      <span style={{ fontSize: 11, color: "#9CA3AF", flexShrink: 0 }}>
                        {hub.spaces?.find((s) => s.id === l.spaceId)?.name || "Space assigned"}
                      </span>
                    )}
                  </div>
                ))}
                {learners.length > 5 && (
                  <button type="button" hidden={!can("learners", "view")} onClick={() => navigate(`/learners?schoolId=${id}`)} style={{ padding: "6px", background: "none", border: "none", color: TEAL, fontSize: 12, fontWeight: 600, fontFamily: "Inter, sans-serif", cursor: "pointer" }}>
                    View all {learners.length} →
                  </button>
                )}
              </div>
            )}
          </Section>
        )}
      </div>

      {/* Deactivate → hand its classes, learners, rooms… to another hub → delete (modules/removals/). */}
      <RemovePersonDialog
        open={confirmDelete}
        kind="hub"
        id={id}
        name={hub.name}
        onClose={() => setConfirmDelete(false)}
        onRemoved={() => { setConfirmDelete(false); navigate("/learning-hubs"); }}
      />

      <ConfirmDialog
        isOpen={confirmStatusToggle}
        title={deactivating ? "Deactivate Learning Hub" : "Activate Learning Hub"}
        message={
          deactivating
            ? `"${hub.name}" will be deactivated. Every learner enrolled here and every educator assigned to it will also be deactivated and lose portal access` +
              (branchCount > 0 ? `, along with its ${branchCount} branch hub${branchCount === 1 ? "" : "s"} and everyone in ${branchCount === 1 ? "it" : "them"}` : "") +
              `. A learner or educator who is still active at another hub keeps their account. Reactivating the hub brings everyone back.`
            : `"${hub.name}" will be reactivated. Its enrollments and everyone tied to it are set active again` +
              (branchCount > 0 ? `, along with its ${branchCount} branch hub${branchCount === 1 ? "" : "s"}` : "") + `.`
        }
        confirmLabel={deactivating ? "Deactivate" : "Activate"}
        cancelLabel="Cancel"
        variant={deactivating ? "danger" : "default"}
        onConfirm={() => {
          setConfirmStatusToggle(false);
          updateHubStatus({ id, status: deactivating ? "inactive" : "active" });
        }}
        onCancel={() => setConfirmStatusToggle(false)}
      />
    </div>
  );
}
