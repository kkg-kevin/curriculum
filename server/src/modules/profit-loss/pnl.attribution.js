const db = require("../../config/db");
const { whereInChunks } = require("../../shared/utils/model.utils");
const R = require("./pnl.rules");

// What each line of the P&L belongs to: a programme and, inside it, one record — a bootcamp run, a
// hub, a Home Learning family, a Tech Club family, a pathway, a competition, an event, a mentor (for
// mentor sessions) or a part of Overheads. Worked out in bulk from the workspace's records; nothing
// is stored. (Separate queries only — several of these tables have a newer collation, never joined.)
//
//   a class            in a bootcamp run → that run (Training (TOT) when it's for educators)
//                      at the Home Learning hub → that child's family
//                      anywhere else → Schools & hubs, its hub
//   a hub              the Home Learning holder → Home Learning; any other → Schools & hubs, that hub
//   an invoice         its own link when set by hand; else by its type and the record behind it
//   an expense line    its link (QA visits and check-ins → Overheads · Quality & support, enquiries →
//                      Overheads · Sales & marketing, "general" → Overheads · General work);
//                      no link → Not linked

const parse = (v) => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
const fullName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(" ").trim();
const day = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : null);
const prettyDate = (d) => (d ? new Date(`${day(d)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null);

const unlinked = (hubId = null) => ({ programme: "unlinked", recordType: null, recordId: null, hubId });

async function createResolver(ws, { invoiceIds = [], bootcampInvoiceIds = [], classIds = [], teacherIds = [] } = {}) {
  const owners = ws.ownerKeys;
  const [hubs, bootcampHubs, bootcamps, households, clubs, subs, competitions, events, bookings, registrations] = await Promise.all([
    db("learning_hubs").whereIn("ownerAdminId", owners).select("id", "name", "isHomeLearning", "status"),
    db("bootcamp_hubs").whereIn("ownerAdminId", owners).select("bootcampId", "hubId", "classIds"),
    db("bootcamps").whereIn("ownerAdminId", owners).select("id", "name", "startDate", "endDate", "audience"),
    db("home_learning_households").whereIn("ownerAdminId", owners).select("id", "guardianName", "town", "status"),
    db("club_memberships").whereIn("ownerAdminId", owners).select("id", "guardianName", "hubId", "status"),
    db("pathway_subscriptions").whereIn("ownerAdminId", owners).select("id", "pathwayTemplateId", "pathwayName", "hubId"),
    db("competitions").whereIn("ownerAdminId", owners).select("id", "name", "edition", "startDate"),
    db("general_events").whereIn("ownerAdminId", owners).select("id", "title", "startDate", "hubId", "bootcampId"),
    db("mentor_bookings").whereIn("ownerAdminId", owners).select("id", "invoiceId", "teacherId", "hubId"),
    db("competition_registrations").whereIn("ownerAdminId", owners).select("id", "invoiceId", "competitionId", "hubId"),
  ]);
  const hubById = new Map(hubs.map((h) => [h.id, h]));
  const bootcampById = new Map(bootcamps.map((b) => [b.id, b]));
  const bootcampOfClass = new Map();
  for (const row of bootcampHubs) for (const classId of parse(row.classIds) || []) bootcampOfClass.set(classId, row.bootcampId);
  const householdById = new Map(households.map((h) => [h.id, h]));
  const clubById = new Map(clubs.map((c) => [c.id, c]));
  const subById = new Map(subs.map((s) => [s.id, s]));
  const competitionById = new Map(competitions.map((c) => [c.id, c]));
  const eventById = new Map(events.map((e) => [e.id, e]));
  const bookingById = new Map(bookings.map((b) => [b.id, b]));
  const bookingByInvoice = new Map(bookings.filter((b) => b.invoiceId).map((b) => [b.invoiceId, b]));
  const registrationByInvoice = new Map(registrations.filter((r) => r.invoiceId).map((r) => [r.invoiceId, r]));

  // Classes: every class at the workspace's hubs, plus any named by a line from elsewhere.
  const classes = await whereInChunks(db, "classes", "schoolId", hubs.map((h) => h.id));
  const missing = classIds.filter((id) => id && !classes.some((c) => c.id === id));
  if (missing.length) classes.push(...(await whereInChunks(db, "classes", "id", missing)));
  const classById = new Map(classes.map((c) => [c.id, c]));
  const enrolments = await whereInChunks(db, "home_learning_enrollments", "classId", classes.map((c) => c.id));
  const householdOfClass = new Map(enrolments.filter((e) => e.householdId).map((e) => [e.classId, e.householdId]));

  // Enquiries behind bootcamp / pathway / older sign-up invoices.
  const leads = (await whereInChunks(db, "leads", "invoiceId", invoiceIds)).map((l) => ({ invoiceId: l.invoiceId, bootcampId: l.bootcampId, householdId: l.homeLearningHouseholdId, clubMembershipId: l.clubMembershipId }));
  const leadByInvoice = new Map(leads.map((l) => [l.invoiceId, l]));
  // A bootcamp invoice made by staff (cash sign-ups, moves) names its run on its line items.
  const bootcampOfInvoice = new Map();
  for (const item of await whereInChunks(db, "billing_invoice_items", "invoiceId", bootcampInvoiceIds)) {
    const meta = parse(item.metadata);
    if (meta?.bootcampId && !bootcampOfInvoice.has(item.invoiceId)) bootcampOfInvoice.set(item.invoiceId, meta.bootcampId);
  }

  // Names for mentors (records of "Mentor sessions") and for teaching-pay lines.
  const allTeacherIds = [...new Set([...teacherIds, ...bookings.map((b) => b.teacherId)].filter(Boolean))];
  const teachers = await whereInChunks(db, "teachers", "id", allTeacherIds);
  const teacherById = new Map(teachers.map((t) => [t.id, t]));

  const hubRecord = (hubId) => {
    const hub = hubById.get(hubId);
    if (!hub) return unlinked(hubId || null);
    if (hub.isHomeLearning) return { programme: "home_learning", recordType: null, recordId: null, hubId };
    return { programme: "hubs", recordType: "hub", recordId: hubId, hubId };
  };
  const bootcampRecord = (bootcampId, hubId = null) => {
    const b = bootcampById.get(bootcampId);
    if (!b) return { programme: "bootcamp", recordType: null, recordId: null, hubId };
    return { programme: b.audience === "educators" ? "training" : "bootcamp", recordType: "bootcamp", recordId: b.id, hubId };
  };
  const householdRecord = (id, hubId = null) => ({ programme: "home_learning", recordType: id ? "household" : null, recordId: id || null, hubId });
  const clubRecord = (id) => ({ programme: "tech_club", recordType: id ? "club" : null, recordId: id || null, hubId: clubById.get(id)?.hubId || null });
  const pathwayRecord = (sub) => {
    if (!sub) return { programme: "pathway", recordType: null, recordId: null, hubId: null };
    const key = sub.pathwayTemplateId || (sub.pathwayName ? `name:${sub.pathwayName}` : null);
    return { programme: "pathway", recordType: key ? "pathway" : null, recordId: key, hubId: sub.hubId || null };
  };
  const mentorRecord = (booking) => ({ programme: "mentor", recordType: booking?.teacherId ? "teacher" : null, recordId: booking?.teacherId || null, hubId: booking?.hubId || null });
  const overhead = (part, hubId = null) => ({ programme: "overheads", recordType: "overhead", recordId: part, hubId });

  function forClass(classId, fallbackHubId = null) {
    const cls = classById.get(classId);
    const bootcampId = bootcampOfClass.get(classId);
    if (bootcampId) return bootcampRecord(bootcampId, cls?.schoolId || fallbackHubId);
    if (!cls) return fallbackHubId ? hubRecord(fallbackHubId) : unlinked();
    if (hubById.get(cls.schoolId)?.isHomeLearning) return householdRecord(householdOfClass.get(classId) || null, cls.schoolId);
    return hubRecord(cls.schoolId);
  }

  function forLink(type, id, hubId = null) {
    switch (type) {
      case "household": return householdRecord(id, hubId);
      case "club": return clubRecord(id);
      case "class": return forClass(id, hubId);
      case "hub": return hubRecord(id);
      case "mentor_booking": return mentorRecord(bookingById.get(id) || { teacherId: null, hubId });
      case "bootcamp": return bootcampRecord(id, hubId);
      case "competition": return { programme: "competition", recordType: "competition", recordId: id, hubId };
      case "general_event": return { programme: "event", recordType: "general_event", recordId: id, hubId: eventById.get(id)?.hubId || hubId };
      case "qa_visit":
      case "hub_checkin":
      case "mentor_checkin": return overhead("quality", hubId);
      case "lead": return overhead("sales", hubId);
      case R.GENERAL: return overhead("general", hubId);
      default: return unlinked(hubId);
    }
  }

  // An invoice: its own link when set by hand ("general" = Other income), else from its type.
  function forInvoice(inv) {
    const hubId = inv.payerHubId || inv.hubId || null;
    if (inv.linkType === R.GENERAL) return { programme: "other", recordType: null, recordId: null, hubId };
    if (inv.linkType && inv.linkId) return forLink(inv.linkType, inv.linkId, hubId);
    const lead = leadByInvoice.get(inv.id);
    switch (inv.invoiceType) {
      case "home_learning": return householdRecord(inv.householdId || lead?.householdId || null, inv.hubId);
      case "tech_club": return clubRecord(inv.clubMembershipId || lead?.clubMembershipId || null);
      case "pathway_subscription": return pathwayRecord(subById.get(inv.pathwaySubscriptionId));
      case "pathway": return { programme: "pathway", recordType: null, recordId: null, hubId };
      case "bootcamp": {
        if (lead?.bootcampId) return bootcampRecord(lead.bootcampId, inv.hubId);
        if (bootcampOfInvoice.has(inv.id)) return bootcampRecord(bootcampOfInvoice.get(inv.id), inv.hubId);
        if (inv.classId && bootcampOfClass.has(inv.classId)) return bootcampRecord(bootcampOfClass.get(inv.classId), inv.hubId);
        return { programme: "bootcamp", recordType: null, recordId: null, hubId };
      }
      case "mentor_booking": return mentorRecord(bookingByInvoice.get(inv.id) || { hubId: inv.hubId });
      case "competition": {
        const reg = registrationByInvoice.get(inv.id);
        return reg ? { programme: "competition", recordType: "competition", recordId: reg.competitionId, hubId: reg.hubId || inv.hubId } : { programme: "competition", recordType: null, recordId: null, hubId };
      }
      case "store_order": return { programme: "store", recordType: null, recordId: null, hubId };
      case "hub_subscription":
      case "hub_usage":
      case "learner_term":
      case "course_module":
        return inv.classId ? forClass(inv.classId, hubId) : hubRecord(hubId);
      default: return { programme: R.programmeOfInvoiceType(inv.invoiceType), recordType: null, recordId: null, hubId };
    }
  }

  // A record's name (and a short second line) for the screens.
  function labelOf(recordType, recordId) {
    switch (recordType) {
      case "hub": { const h = hubById.get(recordId); return { label: h?.name || "A hub", sub: h?.status === "removed" ? "Removed" : null }; }
      case "bootcamp": { const b = bootcampById.get(recordId); return { label: b?.name || "A bootcamp", sub: b?.startDate ? [prettyDate(b.startDate), b.endDate && day(b.endDate) !== day(b.startDate) ? prettyDate(b.endDate) : null].filter(Boolean).join(" – ") : null }; }
      case "household": { const h = householdById.get(recordId); return { label: `${h?.guardianName || "A"} family`, sub: h?.town || null }; }
      case "club": { const c = clubById.get(recordId); return { label: `${c?.guardianName || "A"} family`, sub: hubById.get(c?.hubId)?.name || null }; }
      case "pathway": {
        if (String(recordId).startsWith("name:")) return { label: String(recordId).slice(5), sub: null };
        const s = subs.find((x) => x.pathwayTemplateId === recordId);
        return { label: s?.pathwayName || "A pathway", sub: null };
      }
      case "competition": { const c = competitionById.get(recordId); return { label: [c?.name || "A competition", c?.edition].filter(Boolean).join(" · "), sub: c?.startDate ? prettyDate(c.startDate) : null }; }
      case "general_event": { const e = eventById.get(recordId); return { label: e?.title || "An event", sub: e?.startDate ? prettyDate(e.startDate) : null }; }
      case "teacher": return { label: fullName(teacherById.get(recordId)) || "A mentor", sub: null };
      case "overhead": return { label: R.OVERHEADS[recordId] || "Overheads", sub: null };
      default: return { label: null, sub: null };
    }
  }

  return {
    forInvoice, forClass, forLink, hubRecord, mentorRecord,
    bookingById, hubById, classById, teacherById, labelOf,
    teacherName: (id) => fullName(teacherById.get(id)) || null,
    classLabel: (id) => { const c = classById.get(id); return c ? [c.gradeName, c.streamName].filter(Boolean).join(" · ") || "Class" : null; },
  };
}

module.exports = { createResolver };
