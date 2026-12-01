// Reminders from the admin's to-do pages (1 Dec 2026): when someone was last nudged, so the page
// can say "Reminded today" and a second press the same day sends nothing new.
//   qa_visits.reviewerRemindedAt                 the visit's reviewer, about a review that's overdue
//   mentor_checkin_meetings.educatorsRemindedAt  the round's educators, about a report to write
//   mentor_checkin_meetings.parentRemindedAt     the parent, to confirm their time or approve the report
exports.up = async function up(knex) {
  if (!(await knex.schema.hasColumn("qa_visits", "reviewerRemindedAt"))) {
    await knex.schema.alterTable("qa_visits", (table) => {
      table.datetime("reviewerRemindedAt").nullable();
    });
  }
  for (const column of ["educatorsRemindedAt", "parentRemindedAt"]) {
    if (!(await knex.schema.hasColumn("mentor_checkin_meetings", column))) {
      await knex.schema.alterTable("mentor_checkin_meetings", (table) => {
        table.datetime(column).nullable();
      });
    }
  }
};

exports.down = async function down(knex) {
  if (await knex.schema.hasColumn("qa_visits", "reviewerRemindedAt")) {
    await knex.schema.alterTable("qa_visits", (table) => table.dropColumn("reviewerRemindedAt"));
  }
  for (const column of ["educatorsRemindedAt", "parentRemindedAt"]) {
    if (await knex.schema.hasColumn("mentor_checkin_meetings", column)) {
      await knex.schema.alterTable("mentor_checkin_meetings", (table) => table.dropColumn(column));
    }
  }
};
