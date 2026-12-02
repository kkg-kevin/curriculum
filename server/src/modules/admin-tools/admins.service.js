const db = require("../../config/db");
const UserModel = require("../auth/user.model");
const { organisationIdOf, adminIdsOf, forgetAdmins } = require("../../shared/utils/organisation");
const { rolesOf, extraRolesOf, LINKABLE_ROLES } = require("../auth/account-roles");

// Settings → Admins (2 Dec 2026). The organisation's admins, and making someone who already signs
// in an admin — the user's choices:
//   who      staff, educators and supervisors of this workspace (never hub logins, parents or
//            affiliates); they keep their one login and password
//   roles    an educator (and any other role found by email — hub, parent) is kept as a role they
//            can still sign in as; staff and supervisor end, since an admin does all of that — a
//            supervisor must first hand their educators and claims to someone else
//   removing taking admin rights away gives back what they were before (users.adminPromotion);
//            never yourself, never the last admin, never the organisation's founding admin (its id
//            is the key every record of the organisation carries)
// Admins only (never staff): the routes are authorize("admin") outside attachOwnRecords.

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const lower = (s) => String(s || "").trim().toLowerCase();
const parse = (v) => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
const fullName = (t) => [t?.firstName, t?.lastName].filter(Boolean).join(" ").trim();
const ROLE_WORD = { teacher: "Educator", collaborator: "Staff", supervisor: "Supervisor", school: "Learning hub", learner: "Parent" };

async function orgOf(req) {
  const me = await UserModel.findById(req.user.id);
  const key = organisationIdOf(me);
  return { me, key, adminIds: await adminIdsOf(key) };
}

// The workspace's educators: made by one of its admins, or linked to one of its hubs.
async function workspaceTeachers(key, adminIds) {
  const owners = [...new Set([key, ...adminIds])];
  const hubIds = await db("learning_hubs").whereIn("ownerAdminId", owners).whereNot({ status: "removed" }).pluck("id");
  const [created, linked] = await Promise.all([
    db("teachers").whereIn("createdByAdminId", owners).pluck("id"),
    hubIds.length ? db("teacher_hub_links").whereIn("hubId", hubIds).distinct("teacherId").pluck("teacherId") : [],
  ]);
  const ids = [...new Set([...created, ...linked])];
  return ids.length ? db("teachers").whereIn("id", ids).whereNot({ status: "removed" }).whereNotNull("email").select("id", "email", "firstName", "lastName", "photo") : [];
}

// When each login last signed in (the activity log).
async function lastSignIns(userIds) {
  if (!userIds.length) return new Map();
  const rows = await db("audit_log").whereIn("actorUserId", userIds).where({ action: "login" }).groupBy("actorUserId").select("actorUserId").max({ at: "createdAt" });
  return new Map(rows.map((r) => [r.actorUserId, r.at]));
}

// What still holds a supervisor to the role: educators they look after, claims waiting on them.
async function supervisorHolds(userIds) {
  if (!userIds.length) return new Map();
  const [educators, claims] = await Promise.all([
    db("teachers").whereIn("supervisorId", userIds).whereNot({ status: "removed" }).groupBy("supervisorId").select("supervisorId").count({ n: "*" }),
    db("teacher_claims").whereIn("supervisorId", userIds).where({ status: "pending_supervisor" }).groupBy("supervisorId").select("supervisorId").count({ n: "*" }),
  ]);
  const out = new Map(userIds.map((id) => [id, { educators: 0, claims: 0 }]));
  for (const r of educators) out.get(r.supervisorId).educators = Number(r.n);
  for (const r of claims) out.get(r.supervisorId).claims = Number(r.n);
  return out;
}

function blockerOf(roles, holds) {
  if (!roles.includes("supervisor") || !holds) return null;
  const parts = [];
  if (holds.educators) parts.push(`${holds.educators} ${holds.educators === 1 ? "educator" : "educators"}`);
  if (holds.claims) parts.push(`${holds.claims} ${holds.claims === 1 ? "claim" : "claims"} waiting on them`);
  return parts.length ? `As a supervisor they still have ${parts.join(" and ")}. Hand ${parts.length > 1 || holds.educators !== 1 ? "them" : "it"} to another supervisor first (People → Supervisors).` : null;
}

// Everyone who could be made an admin: staff and supervisors of the organisation, and its
// educators who sign in. Never anyone already an admin or curriculum admin.
async function candidateLogins(key, adminIds) {
  const owners = [...new Set([key, ...adminIds])];
  const teachers = await workspaceTeachers(key, adminIds);
  const emails = [...new Set(teachers.map((t) => lower(t.email)).filter(Boolean))];
  const [team, educatorLogins] = await Promise.all([
    db("users").whereIn("invitedByAdminId", owners).whereNull("deactivatedAt").whereNull("removedAt"),
    emails.length ? db("users").whereRaw(`LOWER(email) IN (${emails.map(() => "?").join(",")})`, emails).whereNull("deactivatedAt").whereNull("removedAt") : [],
  ]);
  const teacherByEmail = new Map(teachers.map((t) => [lower(t.email), t]));
  const people = new Map();
  for (const u of [...team, ...educatorLogins]) {
    if (people.has(u.id) || !u.email) continue;
    const roles = rolesOf(u);
    if (roles.includes("admin") || roles.includes("curriculumAdmin")) continue;
    const teacher = teacherByEmail.get(lower(u.email));
    const kept = roles.filter((r) => (r === "collaborator" || r === "supervisor") ? owners.includes(u.invitedByAdminId) : r === "teacher" ? !!teacher : false);
    if (!kept.length) continue;
    people.set(u.id, { user: u, roles: kept, teacher });
  }
  return [...people.values()];
}

const AdminsService = {
  async list(req) {
    const { me, key, adminIds } = await orgOf(req);
    const admins = adminIds.length ? await db("users").whereIn("id", adminIds).select("id", "name", "email", "photo", "phone", "jobTitle", "createdAt", "extraRoles", "adminPromotion", "deactivatedAt") : [];
    const signIns = await lastSignIns(admins.map((a) => a.id));
    const byIds = [...new Set(admins.map((a) => parse(a.adminPromotion)?.by).filter(Boolean))];
    const byName = new Map(byIds.length ? (await db("users").whereIn("id", byIds).select("id", "name", "email")).map((u) => [u.id, u.name || u.email]) : []);
    return {
      admins: admins.map((a) => {
        const promo = parse(a.adminPromotion);
        return {
          id: a.id, name: a.name, email: a.email, photo: a.photo || null, phone: a.phone || null, jobTitle: a.jobTitle || null,
          you: a.id === me.id, founding: a.id === key, deactivated: !!a.deactivatedAt,
          alsoSignsInAs: extraRolesOf(a).filter((r) => ROLE_WORD[r]).map((r) => ROLE_WORD[r]),
          madeAdmin: promo ? { at: promo.at, by: byName.get(promo.by) || null, was: [promo.role, ...(promo.extraRoles || [])].map((r) => ROLE_WORD[r]).filter(Boolean) } : null,
          addedAt: a.createdAt, lastSignIn: signIns.get(a.id) || null,
          canRemove: a.id !== me.id && a.id !== key && adminIds.length > 1,
        };
      }).sort((x, y) => (y.founding - x.founding) || String(x.name || "").localeCompare(String(y.name || ""))),
    };
  },

  async candidates(req) {
    const { key, adminIds } = await orgOf(req);
    const people = await candidateLogins(key, adminIds);
    const holds = await supervisorHolds(people.filter((p) => p.roles.includes("supervisor")).map((p) => p.user.id));
    const words = lower(req.query?.q).split(/\s+/).filter(Boolean);
    return people.map(({ user, roles, teacher }) => ({
      id: user.id, name: user.name || fullName(teacher) || user.email, email: user.email, photo: user.photo || teacher?.photo || null, jobTitle: user.jobTitle || null,
      roles: roles.map((r) => ROLE_WORD[r]),
      keeps: roles.includes("teacher") ? ["Educator"] : [],
      ends: roles.filter((r) => r === "collaborator" || r === "supervisor").map((r) => ROLE_WORD[r]),
      blocker: blockerOf(roles, holds.get(user.id)),
    }))
      .filter((p) => words.every((w) => lower(`${p.name} ${p.email} ${p.roles.join(" ")}`).includes(w)))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  // Makes one of the candidates an admin of the organisation.
  async promote(req, userId) {
    const { me, key, adminIds } = await orgOf(req);
    const person = (await candidateLogins(key, adminIds)).find((p) => p.user.id === userId);
    if (!person) fail("That person isn't someone you can make an admin here.", 404);
    const blocker = blockerOf(person.roles, (await supervisorHolds([userId])).get(userId));
    if (blocker) fail(blocker, 409);
    const u = person.user;
    const before = { at: new Date().toISOString(), by: me.id, role: u.role, extraRoles: extraRolesOf(u), invitedByAdminId: u.invitedByAdminId || null, roleId: u.roleId || null };
    // Educator, hub and parent roles (found by email) stay; staff, supervisor, Account Manager and
    // affiliate end — an admin does all of that from the admin app.
    const keep = [...new Set(rolesOf(u).filter((r) => LINKABLE_ROLES.includes(r)))];
    await db("users").where({ id: u.id }).update({
      role: "admin", extraRoles: JSON.stringify(keep), organisationId: key, invitedByAdminId: null, roleId: null,
      adminPromotion: JSON.stringify(before), updatedAt: new Date(),
    });
    forgetAdmins(key);
    await require("../notifications/notification.service").notifyPerson(u.id, {
      type: "made_admin",
      title: "You're now an admin",
      message: `${me.name || me.email} made you an admin: you can see, add, change and delete everything in the workspace.${keep.includes("teacher") ? " You can still sign in as an educator too." : ""} Reload the page (or sign in) to open the admin app.`,
      payload: { route: "/" },
    }).catch(() => {});
    return { id: u.id, name: u.name, email: u.email };
  },

  // Takes admin rights away and gives back what they were before.
  async remove(req, adminId) {
    const { me, key, adminIds } = await orgOf(req);
    if (!adminIds.includes(adminId)) fail("That admin isn't in your organisation.", 404);
    if (adminId === me.id) fail("You can't take away your own admin rights. Ask another admin.", 409);
    if (adminId === key) fail("This is the organisation's founding admin: every record of the organisation is filed under their account, so their admin rights stay.", 409);
    if (adminIds.length <= 1) fail("There must always be at least one admin.", 409);
    const u = await UserModel.findById(adminId);
    const promo = parse(u.adminPromotion);
    const linkable = extraRolesOf(u).filter((r) => LINKABLE_ROLES.includes(r));
    let patch;
    let becomes;
    if (promo?.role && promo.role !== "admin") {
      // Back to what they were: their own role and extra roles (plus any role found by email since).
      const roleId = promo.roleId && (await db("access_roles").where({ id: promo.roleId }).first("id")) ? promo.roleId : null;
      const extra = [...new Set([...(promo.extraRoles || []), ...linkable])].filter((r) => r !== promo.role && r !== "admin");
      patch = { role: promo.role, extraRoles: JSON.stringify(extra), invitedByAdminId: promo.invitedByAdminId || (["collaborator", "supervisor"].includes(promo.role) || extra.some((r) => ["collaborator", "supervisor"].includes(r)) ? key : null), roleId };
      becomes = [promo.role, ...extra].map((r) => ROLE_WORD[r]).filter(Boolean);
    } else if (linkable.length) {
      // Made as an admin, but also an educator (or hub, parent): that becomes their role.
      patch = { role: linkable[0], extraRoles: JSON.stringify(linkable.slice(1)), invitedByAdminId: null, roleId: null };
      becomes = linkable.map((r) => ROLE_WORD[r]).filter(Boolean);
    } else {
      // Nothing to go back to: a staff login with no access role, switched off until given one.
      patch = { role: "collaborator", extraRoles: JSON.stringify([]), invitedByAdminId: key, roleId: null, deactivatedAt: new Date() };
      becomes = [];
    }
    await db("users").where({ id: adminId }).update({ ...patch, organisationId: null, adminPromotion: null, updatedAt: new Date() });
    forgetAdmins(key);
    return { id: adminId, name: u.name, email: u.email, becomes, switchedOff: !becomes.length };
  },

  // A new admin's email that already signs in is offered as "someone already here" instead.
  async existingLoginMessage(email) {
    const u = email ? await db("users").whereRaw("LOWER(email) = ?", [lower(email)]).first("id", "role") : null;
    if (!u) return null;
    return rolesOf(u).includes("admin") ? "That email is already an admin." : "That email already signs in. Choose them under \"Someone already here\" to make them an admin: they keep their one login and password.";
  },
};

module.exports = AdminsService;
