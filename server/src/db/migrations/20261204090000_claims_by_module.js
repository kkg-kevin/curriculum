// Educator claims by module (4 Dec 2026, the user's decision — modules/claims/claim.rules.js). A
// course with two or more modules is claimed one module at a time (an advance and a payment per
// module); a course with one module is still claimed whole.
//
// teacher_claims
//   moduleId      the module claimed: its id, "other" (sessions in no module), or null for the
//                 whole course (every claim made before today).
//   moduleName    the module's name and place, kept so the claim still reads after a rename.
//   moduleNumber
//   sessionIds    JSON: the sessions a full claim paid for, so none is ever paid twice.
//   deductions    JSON [{ claimId, amount }]: the advances a full claim took off.
//   liveKey       UNIQUE while a claim waits for review (educator|class|course|unit|type), so two
//                 requests of the same kind for one unit can't be saved at once; cleared once decided.
//   invoiceUrl    now nullable: a module payment its advance covers in full has nothing to invoice.
//
// Backfill for claims already made (all whole-course): each live full claim gets the course's
// sessions as `sessionIds` (it paid for the whole course as it was), and its advanceDeducted as
// `deductions` against that course's advances; each claim still waiting for review gets its
// liveKey. Additive and idempotent.

async function addColumns(knex, table, columns) {
  for (const [name, add] of columns) {
    if (!(await knex.schema.hasColumn(table, name))) {
      await knex.schema.alterTable(table, (t) => add(t));
    }
  }
}

const parse = (value) => {
  if (value == null) return null;
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return null; }
};

exports.up = async function up(knex) {
  await addColumns(knex, "teacher_claims", [
    ["moduleId", (t) => t.string("moduleId", 64).nullable()],
    ["moduleName", (t) => t.string("moduleName", 255).nullable()],
    ["moduleNumber", (t) => t.integer("moduleNumber").nullable()],
    ["sessionIds", (t) => t.json("sessionIds").nullable()],
    ["deductions", (t) => t.json("deductions").nullable()],
    ["liveKey", (t) => t.string("liveKey", 255).nullable().unique()],
  ]);
  await knex.raw("ALTER TABLE teacher_claims MODIFY invoiceUrl VARCHAR(500) NULL");

  const claims = await knex("teacher_claims").whereIn("type", ["advance", "full"]).whereNot("status", "rejected")
    .select("id", "teacherId", "classId", "courseId", "type", "status", "amount", "advanceDeducted", "sessionIds", "deductions", "liveKey", "createdAt")
    .orderBy("createdAt", "asc");

  // Full claims: the sessions they paid for, and the advances they took off.
  const sessionsOf = new Map();
  const used = new Map();
  for (const claim of claims.filter((c) => c.type === "full")) {
    const patch = {};
    if (!parse(claim.sessionIds)) {
      if (!sessionsOf.has(claim.courseId)) sessionsOf.set(claim.courseId, (await knex("course_sessions").where({ courseId: claim.courseId }).select("id")).map((s) => s.id));
      patch.sessionIds = JSON.stringify(sessionsOf.get(claim.courseId));
    }
    if (!parse(claim.deductions)) {
      let need = Number(claim.advanceDeducted) || 0;
      const list = [];
      const advances = claims.filter((a) => a.type === "advance" && a.teacherId === claim.teacherId && a.classId === claim.classId && a.courseId === claim.courseId);
      for (const a of advances) {
        if (need <= 0) break;
        const left = Number(a.amount) - (used.get(a.id) || 0);
        const take = Math.min(left, need);
        if (take > 0) {
          list.push({ claimId: a.id, amount: take });
          used.set(a.id, (used.get(a.id) || 0) + take);
          need -= take;
        }
      }
      patch.deductions = JSON.stringify(list);
    }
    if (Object.keys(patch).length) await knex("teacher_claims").where({ id: claim.id }).update(patch);
  }

  // Claims waiting for review hold their unit's key (the whole course).
  for (const claim of claims.filter((c) => ["pending_supervisor", "pending_admin"].includes(c.status) && !c.liveKey)) {
    const liveKey = [claim.teacherId, claim.classId, claim.courseId, "course", claim.type].join("|");
    try {
      await knex("teacher_claims").where({ id: claim.id }).update({ liveKey });
    } catch (err) {
      // Two identical requests already waiting (from before the key existed): the later one goes
      // without it.
      if (err.code !== "ER_DUP_ENTRY") throw err;
    }
  }
};

exports.down = async function down(knex) {
  for (const column of ["liveKey", "deductions", "sessionIds", "moduleNumber", "moduleName", "moduleId"]) {
    if (await knex.schema.hasColumn("teacher_claims", column)) {
      await knex.schema.alterTable("teacher_claims", (t) => t.dropColumn(column));
    }
  }
};
