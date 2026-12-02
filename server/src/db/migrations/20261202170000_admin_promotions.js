// Making someone who already signs in an admin (2 Dec 2026, admin-tools/admins.service.js). A staff
// member, an educator or a supervisor keeps their one login and becomes an admin of the
// organisation; what they were before is kept here so taking admin rights away gives it back.
//   users.adminPromotion  { at, by, role, extraRoles, invitedByAdminId, roleId } — null for an admin
//                         made as a new login (or before this existed)
exports.up = async function up(knex) {
  if (!(await knex.schema.hasColumn("users", "adminPromotion"))) {
    await knex.schema.alterTable("users", (t) => { t.json("adminPromotion").nullable(); });
  }
};

exports.down = async function down(knex) {
  if (await knex.schema.hasColumn("users", "adminPromotion")) {
    await knex.schema.alterTable("users", (t) => { t.dropColumn("adminPromotion"); });
  }
};
