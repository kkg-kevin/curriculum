const db = require("../../config/db");

// Keep training-only educators in Learners → TOT learners, not educator lists. Someone who is a
// TOT learner can also appear as an educator when they have been assigned a course to teach. This
// shared filter is used by admin/hub educator lists and educator analytics.

// Whether this learner record holds an active place in a TOT class (a class of a curriculum for
// educators) — what makes an Active educator ALSO a TOT learner. Withdrawn from every TOT class (or
// never placed), an Active educator is an educator only: no TOT learner sign-in, nothing to switch to.
async function hasActiveTotPlace(learnerId) {
  if (!learnerId) return false;
  return !!(await db("learner_hub_links as l")
    .join("classes as c", "c.id", "l.classId")
    .join("curricula as cu", "cu.id", "c.curriculumId")
    .where({ "l.learnerId": learnerId, "l.status": "active", "cu.audience": "educators" })
    .first("l.id"));
}

// Of these educators (all, when null), the ids that are TOT learners and have no teaching-course
// assignment. A learner record alone does not make someone a TOT learner: they must still be in
// training or hold an active place in an educators' curriculum, matching account-roles.js.
async function totOnlyTeacherIds(teacherIds = null) {
  if (Array.isArray(teacherIds) && teacherIds.length === 0) return new Set();
  let q = db("teachers as t").join("learners as l", "l.teacherId", "t.id").select("t.id", "t.status", "l.id as learnerId");
  if (teacherIds) q = q.whereIn("t.id", teacherIds);
  const linked = await q;
  if (!linked.length) return new Set();

  const learnerIds = linked.map((r) => r.learnerId);
  const activeTotLearners = new Set((await db("learner_hub_links as l")
    .join("classes as c", "c.id", "l.classId")
    .join("curricula as cu", "cu.id", "c.curriculumId")
    .whereIn("l.learnerId", learnerIds)
    .where({ "l.status": "active", "cu.audience": "educators" })
    .distinct("l.learnerId")).map((r) => r.learnerId));

  const totLearners = linked.filter((r) => r.status === "in_training" || activeTotLearners.has(r.learnerId));
  if (!totLearners.length) return new Set();
  const totTeacherIds = [...new Set(totLearners.map((r) => r.id))];
  const assigned = new Set(await db("class_course_teacher_links")
    .whereIn("teacherId", totTeacherIds).distinct("teacherId").pluck("teacherId"));
  return new Set(totTeacherIds.filter((id) => !assigned.has(id)));
}

// The educators without those who are TOT learners only.
async function withoutTotOnly(teachers) {
  const totOnly = await totOnlyTeacherIds(teachers.map((t) => t.id));
  return totOnly.size ? teachers.filter((t) => !totOnly.has(t.id)) : teachers;
}

module.exports = { hasActiveTotPlace, totOnlyTeacherIds, withoutTotOnly };
