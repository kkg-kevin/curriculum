// Reminders from the Hub Check-ins to-do page (1 Dec 2026): when someone was last nudged, so the
// page can say "Reminded today" and a second press the same day sends nothing new.
//   checkin_sessions.leadsRemindedAt   the Account Manager and Training Lead, about a report to write
//   checkin_tasks.nudgedAt             the person a task is for, about a task past its deadline
//                                      (remindedFor stays the automatic once-per-deadline notice)
exports.up = async function up(knex) {
  if (!(await knex.schema.hasColumn("checkin_sessions", "leadsRemindedAt"))) {
    await knex.schema.alterTable("checkin_sessions", (table) => table.datetime("leadsRemindedAt").nullable());
  }
  if (!(await knex.schema.hasColumn("checkin_tasks", "nudgedAt"))) {
    await knex.schema.alterTable("checkin_tasks", (table) => table.datetime("nudgedAt").nullable());
  }
};

exports.down = async function down(knex) {
  if (await knex.schema.hasColumn("checkin_sessions", "leadsRemindedAt")) {
    await knex.schema.alterTable("checkin_sessions", (table) => table.dropColumn("leadsRemindedAt"));
  }
  if (await knex.schema.hasColumn("checkin_tasks", "nudgedAt")) {
    await knex.schema.alterTable("checkin_tasks", (table) => table.dropColumn("nudgedAt"));
  }
};
