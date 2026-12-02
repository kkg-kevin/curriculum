// Profit & loss, phase 3 (2 Dec 2026, modules/profit-loss/pnl.budgets.js): budgets — what a
// bootcamp run, a hub, a family, a competition or an event is expected to cost (and bring in), shown
// against what it actually did. Never inside the P&L totals.
//   pnl_cost_templates  one per programme per workspace: the cost lines a record of that programme
//                       usually has — [{ id, category, label, basis: fixed | per_learner |
//                       per_session | per_day, amount }] — and optional expected money in
//                       ({ basis: fixed | per_learner, amount }). A category is an expense category
//                       or one of the P&L's own kinds (teaching, mentor_pay, hub_shares, commissions).
//   pnl_budgets         one per record (recordType + recordId, UNIQUE per workspace): its own lines
//                       (started from its programme's template), revenue, quantities typed in
//                       ({ learners, sessions, days } — otherwise worked out from the record), and
//                       alertedAt (the admins were told it went over; cleared when it's back under),
//                       period: "all" (a run, a competition, an event — its whole life) or "year"
//                       (an ongoing hub or family — this calendar year)
//   pnl_settings.budgetAlertPercent  tell the admins once a record's costs pass its budget by this
//                       much (default 10; 0 = never)
// Newer collation, like the other new tables: never SQL-join them to older ones.
const { id, timestamps } = require("../helpers");

exports.up = async function up(knex) {
  if (!(await knex.schema.hasTable("pnl_cost_templates"))) {
    await knex.schema.createTable("pnl_cost_templates", (t) => {
      id(t);
      t.string("ownerAdminId", 36).notNullable();
      t.string("programme", 30).notNullable();
      t.json("lines").nullable();
      t.json("revenue").nullable();
      t.string("updatedBy", 36).nullable();
      timestamps(t);
      t.unique(["ownerAdminId", "programme"], "pnl_cost_templates_owner_programme_unique");
    });
  }
  if (!(await knex.schema.hasTable("pnl_budgets"))) {
    await knex.schema.createTable("pnl_budgets", (t) => {
      id(t);
      t.string("ownerAdminId", 36).notNullable();
      t.string("recordType", 30).notNullable();
      t.string("recordId", 64).notNullable();
      t.string("programme", 30).nullable();
      t.string("recordLabel", 255).nullable();
      t.json("lines").nullable();
      t.json("revenue").nullable();
      t.json("quantities").nullable();
      t.string("period", 10).notNullable().defaultTo("all");
      t.text("notes").nullable();
      t.datetime("alertedAt").nullable();
      t.string("updatedBy", 36).nullable();
      timestamps(t);
      t.unique(["ownerAdminId", "recordType", "recordId"], "pnl_budgets_owner_record_unique");
    });
  }
  if (!(await knex.schema.hasColumn("pnl_budgets", "period"))) {
    await knex.schema.alterTable("pnl_budgets", (t) => { t.string("period", 10).notNullable().defaultTo("all"); });
  }
  if (!(await knex.schema.hasColumn("pnl_settings", "budgetAlertPercent"))) {
    await knex.schema.alterTable("pnl_settings", (t) => { t.integer("budgetAlertPercent").notNullable().defaultTo(10); });
  }
};

exports.down = async function down(knex) {
  if (await knex.schema.hasColumn("pnl_settings", "budgetAlertPercent")) {
    await knex.schema.alterTable("pnl_settings", (t) => { t.dropColumn("budgetAlertPercent"); });
  }
  await knex.schema.dropTableIfExists("pnl_budgets");
  await knex.schema.dropTableIfExists("pnl_cost_templates");
};
