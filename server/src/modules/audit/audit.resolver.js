// Works out, from a request's method and path alone, WHAT is being changed — so every route is
// covered by the activity log without each controller having to say so.
//
//   PUT    /api/bootcamps/<id>                          → update the bootcamp <id>
//   POST   /api/courses/<id>/sessions                   → create a session in the course <id>
//   DELETE /api/courses/<id>/competencies/links/<cid>   → remove competency <cid> from course <id>
//   POST   /api/billing/<id>/issue                      → "issue" on the invoice <id>
//
// A path is read left to right: a word names a collection (looked up below), an id selects a
// record of the collection just named. Words that aren't a known collection are kept as the
// action's own name ("issue", "promote learners"). An unknown route therefore still produces a
// sensible entry about its top-level record rather than nothing.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// First path segment after /api → the records it manages. `module` is the staff-permission /
// sidebar area, used to filter the log.
const ROOTS = {
  curricula: { table: "curricula", noun: "curriculum", module: "curriculum" },
  competencies: { table: "competencies", noun: "competency", module: "settings" },
  "pathway-templates": { table: "pathway_templates", noun: "pathway", module: "settings" },
  "system-levels": { table: "system_levels", noun: "system level", module: "settings" },
  inventory: { table: "items", noun: "item", module: "settings" },
  items: { table: "items", noun: "item", module: "settings" },
  "learning-hubs": { table: "learning_hubs", noun: "learning hub", module: "learning-hubs" },
  teachers: { table: "teachers", noun: "educator", module: "teachers" },
  classes: { table: "classes", noun: "class", module: "classes" },
  "class-groups": { table: "class_groups", noun: "class group", module: "classes" },
  rooms: { table: "rooms", noun: "room", module: "classes" },
  learners: { table: "learners", noun: "learner", module: "learners" },
  // Moving a learner between programmes (modules/learner-moves/): POST /api/learner-moves/<id>/move.
  "learner-moves": { table: "learners", noun: "learner", module: "learners" },
  "home-learning": { table: "home_learning_households", noun: "household", module: "home-learning" },
  "tech-clubs": { table: "club_memberships", noun: "club membership", module: "tech-clubs" },
  courses: { table: "courses", noun: "course", module: "courses" },
  attendance: { table: "attendance", noun: "attendance record", module: "attendance" },
  timetable: { table: "timetable_slots", noun: "timetable slot", module: "timetable" },
  assessments: { table: "assessments", noun: "assessment", module: "assessments" },
  "assessment-submissions": { table: null, noun: "assessment work", module: "assessments" },
  reports: { table: "reports", noun: "report", module: "reports" },
  competitions: { table: "competitions", noun: "competition", module: "competitions" },
  bootcamps: { table: "bootcamps", noun: "bootcamp", module: "bootcamps" },
  "general-events": { table: "general_events", noun: "event", module: "general-events" },
  billing: { table: "billing_invoices", noun: "invoice", module: "billing" },
  "hub-visits": { table: "hub_visits", noun: "hub visit", module: "hub-visits" },
  leads: { table: "leads", noun: "enquiry", module: "enquiries" },
  claims: { table: "teacher_claims", noun: "claim", module: "claims" },
  expenses: { table: "expense_claims", noun: "expense claim", module: "expenses" },
  "profit-loss": { table: null, noun: "profit & loss settings", module: "profit-loss" },
  checkins: { table: null, noun: "hub check-in", module: "checkins" },
  qa: { table: null, noun: "QA visit", module: "qa" },
  "mentor-checkins": { table: null, noun: "parent check-in", module: "mentor-checkins" },
  "mentor-standards": { table: null, noun: "mentor standards", module: "settings" },
  // Newer modules (named 12 Nov 2026 so their entries read properly and attach to their record).
  affiliates: { table: "affiliates", noun: "affiliate", module: "affiliates" },
  "pathway-subscriptions": { table: "pathway_subscriptions", noun: "pathway subscription", module: "pathway-subscriptions" },
  "mentor-bookings": { table: "mentor_bookings", noun: "mentor booking", module: "mentor-bookings" },
  certificates: { table: "certificates", noun: "certificate", module: "reports" },
  tot: { table: null, noun: "educator training (TOT)", module: "teachers" },
  "educator-profiles": { table: "teachers", noun: "educator profile", module: "teachers" },
  "mentor-reviews": { table: "mentor_reviews", noun: "parent review", module: "teachers" },
  analytics: { table: null, noun: "analytics", module: "reports" },
  "payment-settings": { table: null, noun: "payment settings", module: "settings" },
  "certificate-settings": { table: null, noun: "certificate settings", module: "settings" },
  // Removing a person: deactivate → transfer → delete (modules/removals/).
  removals: { table: null, noun: "removal", module: "people" },
  "admin-tools": { table: null, noun: "workspace", module: "people" },
  access: { table: null, noun: "workspace", module: "people" },
  sharing: { table: null, noun: "workspace", module: "people" },
  "email-settings": { table: null, noun: "workspace", module: "people" },
  auth: { table: null, noun: "account", module: "account" },
  public: { table: null, noun: "website", module: "website" },
};

// A word further along the path → the collection it names. Keyed by the root it appears under,
// with "*" for names that mean the same everywhere.
const COLLECTIONS = {
  "*": {
    sessions: { table: "course_sessions", noun: "session" },
    modules: { table: "course_modules", noun: "module" },
    versions: { table: "curriculum_versions", noun: "version" },
    "age-categories": { table: "age_categories", noun: "developmental stage" },
    levels: { table: "progress_levels", noun: "progress level" },
    bands: { table: "performance_bands", noun: "performance band" },
    "pathway-bands": { table: "performance_bands", noun: "performance band" },
    "assessment-types": { table: "assessment_types", noun: "assessment type" },
    "evidence-types": { table: "evidence_types", noun: "evidence type" },
    availability: { table: "teacher_availability_slots", noun: "availability slot" },
    games: { table: "event_games", noun: "game" },
    roles: { table: "access_roles", noun: "role" },
    collaborators: { table: "users", noun: "staff member" },
    users: { table: "users", noun: "user account" },
    connections: { table: "admin_connections", noun: "sharing connection" },
    packages: { table: "home_learning_packages", noun: "package" },
    "club-packages": { table: "club_packages", noun: "club package" },
    batches: { table: "billing_invoice_batches", noun: "invoice batch" },
    issues: { table: "assessment_issues", noun: "issued assessment" },
    submissions: { table: "assessment_submissions", noun: "submission" },
    admins: { table: "users", noun: "admin" },
    skips: { table: "timetable_session_skips", noun: "session change" },
    supervisors: { table: "users", noun: "supervisor" },
  },
  curricula: { pathways: { table: "pathways", noun: "pathway" } },
  billing: { "payment-notices": { table: "payment_notices", noun: "payment notice" }, orders: { table: "orders", noun: "order" } },
  bootcamps: { hubs: { table: "bootcamp_hubs", noun: "hub run" } },
  courses: { folders: { table: "course_folders", noun: "course folder" } },
  assessments: { folders: { table: "assessment_folders", noun: "assessment folder" } },
  checkins: {
    schedules: { table: "checkin_schedules", noun: "check-in schedule" },
    sessions: { table: "checkin_sessions", noun: "hub check-in" },
    templates: { table: "checkin_templates", noun: "check-in template" },
    tasks: { table: "checkin_tasks", noun: "check-in task" },
  },
  "mentor-checkins": {
    templates: { table: "mentor_checkin_templates", noun: "parent check-in template" },
    rounds: { table: "mentor_checkin_rounds", noun: "parent check-in round" },
    meetings: { table: "mentor_checkin_meetings", noun: "parent check-in" },
  },
  affiliates: {
    referrals: { table: "affiliate_referrals", noun: "referral" },
    commissions: { table: "affiliate_commissions", noun: "commission" },
    payouts: { table: "affiliate_payouts", noun: "payout" },
    prospects: { table: "affiliate_prospects", noun: "prospect" },
  },
  // Pathway plans (Billing → Packages → Pathway plans) — not Home Learning's "packages".
  "pathway-subscriptions": { packages: { table: "pathway_packages", noun: "pathway plan" } },
  "mentor-bookings": {
    help: { table: "mentor_help_requests", noun: "help request" },
    hubs: { table: "learning_hubs", noun: "learning hub" },
  },
  tot: { educators: { table: "teachers", noun: "educator" } },
  "general-events": { registrations: { table: "general_event_registrations", noun: "registration" } },
  "educator-profiles": { requests: { table: "mentor_requests", noun: "mentor request" } },
  analytics: { followups: { table: "learner_followups", noun: "follow-up" } },
  qa: {
    templates: { table: "qa_templates", noun: "QA template" },
    schedules: { table: "qa_schedules", noun: "QA visit schedule" },
    visits: { table: "qa_visits", noun: "QA visit" },
  },
  "tech-clubs": { children: { table: "learners", noun: "child" } },
  // Profit & loss: costs paid directly and costs that repeat (modules/profit-loss/pnl.costs.js).
  "profit-loss": { costs: { table: "org_costs", noun: "cost paid directly" }, schedules: { table: "org_cost_schedules", noun: "regular cost" }, templates: { table: "pnl_cost_templates", noun: "cost template" }, budgets: { table: "pnl_budgets", noun: "budget" } },
  competitions: { hubs: { table: "competition_hubs", noun: "hub run" } },
  removals: {
    teacher: { table: "teachers", noun: "educator" },
    hub: { table: "learning_hubs", noun: "learning hub" },
    supervisor: { table: "users", noun: "supervisor" },
    affiliate: { table: "affiliates", noun: "affiliate" },
  },
};

// "<thing>/links[/<id>]" attaches or detaches an existing record — the id is that record's.
const LINKED = {
  competencies: { table: "competencies", noun: "competency", bodyKey: "competencyId" },
  pathways: { table: "pathway_templates", noun: "pathway", bodyKey: "pathwayId" },
  inventory: { table: "items", noun: "material", bodyKey: "inventoryItemId" },
  hubs: { table: "learning_hubs", noun: "learning hub", bodyKey: "hubId" },
  teachers: { table: "teachers", noun: "educator", bodyKey: "teacherId" },
  courses: { table: "courses", noun: "course", bodyKey: "courseId" },
  curricula: { table: "curricula", noun: "curriculum", bodyKey: "curriculumId" },
};

// Requests that change nothing worth a line in the log, or are recorded by hand elsewhere.
const SKIP = [
  /^\/api\/auth\/(activity|login|logout|forgot-password|reset-password|verify-password|signup)$/, // sign-in events: audit.service's recordAuth
  /^\/api\/notifications(\/|$)/, // marking your own notifications read
  /^\/api\/public\/email-preferences\//, // your own email choices, from an email's footer link — the address carries that person's token
  /^\/api\/uploads(\/|$)/, // the upload itself; the save that uses the file is what's logged
  /^\/api\/expenses\/files(\/|$)/, // an expense receipt being uploaded; the claim's save is logged
  /^\/api\/profit-loss\/costs\/files(\/|$)/, // proof for a cost being uploaded; the cost's save is logged
  // Digifunzi Connect: what learners write, send and react to stays out of the staff activity log
  // (messages are read by moderators only through a report). Moderation, communities, challenges,
  // Settings and parents' consent are still logged — and in Connect's own moderation history.
  /^\/api\/connect\/(me|files|people|connections|conversations|messages|posts|comments|projects|reports)(\/|$)/,
  // Reading and answering announcements (seen, "I've read this", reactions, comments — children's
  // too). Writing and sending them (/api/connect/admin/announcements) is logged.
  /^\/api\/announcements(\/|$)/,
  /^\/api\/audit(\/|$)/,
  /\/(preview|search|validate|check|export)$/, // work things out, save nothing
  /^\/api\/assessment-submissions\/submissions$/, // a learner opening an assessment
  /^\/api\/assessment-submissions\/submissions\/[^/]+\/draft$/, // autosave while answering
  /^\/api\/(assessments|courses)\/drafts(\/|$)/, // autosave while building; the Save that follows is what's logged
  /^\/api\/assessment-submissions\/issues\/course-progress$/, // automatic, on finishing a session
  /^\/api\/public\/diagnostics\//, // anonymous website diagnostic attempts
  // Safaricom's M-Pesa callbacks and the website's pay-without-signing-in links: each address
  // carries a secret token, and the money itself is recorded in billing's own audit trail.
  /^\/api\/public\/pay-hooks\//,
  /^\/api\/public\/payments\//,
];

const normalise = (path) => String(path || "").split("?")[0].toLowerCase().replace(/\/+$/, "");

function shouldSkip(path) {
  const clean = normalise(path);
  return SKIP.some((pattern) => pattern.test(clean));
}

/**
 * { module, root, entity, parent, linked, collection, words, action } — or null when the path
 * isn't under /api.
 *   entity      the record being changed: { table, id, noun } (deepest one the path names)
 *   parent      the top-level record it sits under, when different
 *   linked      for "…/links": what is being attached/detached: { table, noun, id? , bodyKey }
 *   collection  set when the path ends on a collection, i.e. something is being added to it
 *   words       leftover path words — the action's own name
 */
function resolve(method, rawPath) {
  const segments = normalise(rawPath).split("/").filter(Boolean);
  if (segments[0] !== "api" || segments.length < 2) return null;
  const rootKey = segments[1];
  const root = ROOTS[rootKey] || { table: null, noun: rootKey.replace(/-/g, " "), module: rootKey };
  const verb = String(method).toUpperCase();

  let pending = root.table ? { table: root.table, noun: root.noun } : null;
  let entity = null;
  let parent = null;
  let linked = null;
  const words = [];
  let lastWord = null;

  for (const segment of segments.slice(2)) {
    if (UUID.test(segment)) {
      if (linked && !linked.id) linked.id = segment;
      else if (pending) {
        if (entity && !parent) parent = entity;
        entity = { ...pending, id: segment };
        pending = null;
      }
      continue;
    }
    if (segment === "links" && lastWord && LINKED[lastWord]) {
      // "competencies/links": the word before wasn't a collection of its own after all.
      if (words[words.length - 1] === lastWord) words.pop();
      linked = { ...LINKED[lastWord] };
      pending = null;
      lastWord = segment;
      continue;
    }
    const collection = (COLLECTIONS[rootKey] || {})[segment] || COLLECTIONS["*"][segment];
    if (collection) pending = { ...collection };
    else {
      words.push(segment.replace(/-/g, " "));
      pending = null;
    }
    lastWord = segment;
  }

  let action;
  if (linked) action = verb === "DELETE" ? "unlink" : "link";
  else if (verb === "DELETE") action = "delete";
  else if (verb === "PUT" || verb === "PATCH") action = "update";
  else if (pending) action = "create"; // the path ends on a collection: something is added to it
  else if (words.length) action = words.join(" ");
  else action = entity ? "update" : "create";

  return { module: root.module, root: rootKey, rootNoun: root.noun, entity, parent, linked, collection: pending, words, action };
}

module.exports = { resolve, shouldSkip, UUID, ROOTS };
