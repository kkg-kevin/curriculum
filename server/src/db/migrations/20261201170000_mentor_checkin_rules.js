const { id, fk, timestamps } = require("../helpers");

// Automatic parent–mentor check-ins (1 Dec 2026) — modules/mentor-checkins/mentor-checkin.automation.js.
//
//   mentor_checkin_rules     "after this session of this course, set up parent check-ins", with
//                            the same settings a round has (days, hours, length, how it's held,
//                            template). `trigger`: "class" — when the class reaches the session on
//                            its timetable, one round for its families; "learner" — when each
//                            learner reaches it (their session report is published), a check-in
//                            for their family. `point`: a chosen session, halfway, or the last.
//   mentor_checkin_rule_targets  what a rule did for each class (and, for "learner" rules, each
//                            learner): set up / waiting / skipped / a problem, with why — keyed
//                            (ruleId, targetKey), so running again never does anything twice. A
//                            class's row also holds "paused" and, for learner rules, its rolling
//                            round.
//   mentor_checkin_rounds.ruleId  the rule that set a round up (null: set up by hand).
exports.up = async function up(knex) {
  if (!(await knex.schema.hasTable("mentor_checkin_rules"))) {
    await knex.schema.createTable("mentor_checkin_rules", (table) => {
      id(table);
      fk(table, "ownerAdminId").notNullable();
      fk(table, "courseId").notNullable();
      table.string("trigger", 10).notNullable().defaultTo("class");
      table.string("point", 10).notNullable().defaultTo("session");
      fk(table, "sessionId").nullable();
      table.integer("offsetDays").notNullable().defaultTo(2);
      table.integer("windowDays").notNullable().defaultTo(10);
      table.json("days").notNullable();
      table.string("dayStart", 5).notNullable();
      table.string("dayEnd", 5).notNullable();
      table.integer("minutes").notNullable().defaultTo(20);
      table.integer("gapMinutes").notNullable().defaultTo(5);
      table.string("spread", 10).notNullable().defaultTo("spread");
      table.string("format", 10).notNullable().defaultTo("in_person");
      table.string("meetingLink", 500).nullable();
      table.string("location", 255).nullable();
      fk(table, "templateId").nullable();
      table.integer("skipRecentDays").notNullable().defaultTo(21);
      table.string("status", 10).notNullable().defaultTo("active");
      // Learners who reach the session from this day on (a new rule never works through history).
      table.string("activeFrom", 10).notNullable();
      fk(table, "createdBy").nullable();
      fk(table, "updatedBy").nullable();
      timestamps(table);
      table.index(["ownerAdminId", "status"]);
      table.index("courseId");
    });
  }
  if (!(await knex.schema.hasTable("mentor_checkin_rule_targets"))) {
    await knex.schema.createTable("mentor_checkin_rule_targets", (table) => {
      id(table);
      fk(table, "ruleId").notNullable();
      fk(table, "ownerAdminId").notNullable();
      table.string("targetKey", 90).notNullable();
      table.string("kind", 10).notNullable();
      fk(table, "classId").notNullable();
      fk(table, "learnerId").nullable();
      table.string("state", 12).notNullable().defaultTo("waiting");
      table.text("note").nullable();
      fk(table, "roundId").nullable();
      fk(table, "meetingId").nullable();
      table.string("triggerDate", 10).nullable();
      table.boolean("paused").notNullable().defaultTo(false);
      table.boolean("toldAdmins").notNullable().defaultTo(false);
      table.datetime("checkedAt").nullable();
      timestamps(table);
      table.unique(["ruleId", "targetKey"]);
      table.index(["ownerAdminId", "state"]);
      table.index("classId");
    });
  }
  if (!(await knex.schema.hasColumn("mentor_checkin_rounds", "ruleId"))) {
    await knex.schema.alterTable("mentor_checkin_rounds", (table) => {
      fk(table, "ruleId").nullable();
      table.index("ruleId");
    });
  }
};

exports.down = async function down(knex) {
  if (await knex.schema.hasColumn("mentor_checkin_rounds", "ruleId")) {
    await knex.schema.alterTable("mentor_checkin_rounds", (table) => table.dropColumn("ruleId"));
  }
  await knex.schema.dropTableIfExists("mentor_checkin_rule_targets");
  await knex.schema.dropTableIfExists("mentor_checkin_rules");
};
