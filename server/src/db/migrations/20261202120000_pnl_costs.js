// Profit & loss, phase 2 (2 Dec 2026, modules/profit-loss/): costs the organisation pays directly
// (rent, salaries, venue hire, internet — nobody claims them back), costs that repeat, where each
// expense category counts by default, and how overheads are shared across programmes.
//   org_costs           one cost paid (or to pay) directly: what, how much, when, what it was for
//                       (a record — linkType / linkId / linkLabel as on expense lines —, else a whole
//                       programme, else its category's default). A cost made by a schedule carries
//                       scheduleId + occurrenceDate, UNIQUE, so it is never made twice.
//   org_cost_files      proof (receipt photo, PDF) — kept in uploads/.expenses/ like expense proof
//   org_cost_schedules  a cost that repeats: weekly / monthly / quarterly / yearly from startOn
//                       (to endOn); each due date becomes an org_costs row; skippedDates are dates
//                       whose cost was deleted by hand (never made again)
//   pnl_settings        one row per workspace: categoryProgrammes { categoryKey: programme } and
//                       overheadSplit { method: none | revenue | percent, percents { programme: % } }
// Newer collation, like the other new tables: never SQL-join them to older ones.
const { id, timestamps } = require("../helpers");

exports.up = async function up(knex) {
  if (!(await knex.schema.hasTable("org_costs"))) {
    await knex.schema.createTable("org_costs", (t) => {
      id(t);
      t.string("ownerAdminId", 36).notNullable();
      t.string("number", 20).nullable();
      t.string("title", 200).notNullable();
      t.string("category", 60).nullable();
      t.string("vendor", 200).nullable();
      t.decimal("amount", 12, 2).notNullable();
      t.string("currency", 3).notNullable().defaultTo("KES");
      t.date("spentOn").notNullable();
      t.enu("status", ["paid", "to_pay"]).notNullable().defaultTo("paid");
      t.date("paidOn").nullable();
      t.string("paymentMethod", 20).nullable();
      t.string("paymentReference", 120).nullable();
      t.string("programme", 30).nullable();
      t.string("linkType", 30).nullable();
      t.string("linkId", 36).nullable();
      t.string("linkLabel", 255).nullable();
      t.text("notes").nullable();
      t.string("scheduleId", 36).nullable();
      t.date("occurrenceDate").nullable();
      t.string("createdBy", 36).nullable();
      t.string("createdByName", 150).nullable();
      timestamps(t);
      t.index(["ownerAdminId", "spentOn"], "org_costs_owner_spent_index");
      t.unique(["scheduleId", "occurrenceDate"], "org_costs_schedule_occurrence_unique");
    });
  }
  if (!(await knex.schema.hasTable("org_cost_files"))) {
    await knex.schema.createTable("org_cost_files", (t) => {
      id(t);
      t.string("ownerAdminId", 36).notNullable();
      t.string("costId", 36).nullable();
      t.string("storedName", 120).notNullable();
      t.string("filename", 255).notNullable();
      t.string("mimeType", 100).nullable();
      t.integer("size").nullable();
      t.string("uploadedBy", 36).nullable();
      t.datetime("createdAt").notNullable().defaultTo(knex.fn.now());
      t.index("costId");
      t.index(["uploadedBy", "costId"]);
    });
  }
  if (!(await knex.schema.hasTable("org_cost_schedules"))) {
    await knex.schema.createTable("org_cost_schedules", (t) => {
      id(t);
      t.string("ownerAdminId", 36).notNullable();
      t.string("title", 200).notNullable();
      t.string("category", 60).nullable();
      t.string("vendor", 200).nullable();
      t.decimal("amount", 12, 2).notNullable();
      t.string("currency", 3).notNullable().defaultTo("KES");
      t.enu("frequency", ["weekly", "monthly", "quarterly", "yearly"]).notNullable().defaultTo("monthly");
      t.date("startOn").notNullable();
      t.date("endOn").nullable();
      t.boolean("markPaid").notNullable().defaultTo(true);
      t.string("paymentMethod", 20).nullable();
      t.string("programme", 30).nullable();
      t.string("linkType", 30).nullable();
      t.string("linkId", 36).nullable();
      t.string("linkLabel", 255).nullable();
      t.text("notes").nullable();
      t.json("skippedDates").nullable();
      t.boolean("active").notNullable().defaultTo(true);
      t.string("createdBy", 36).nullable();
      timestamps(t);
      t.index("ownerAdminId");
    });
  }
  if (!(await knex.schema.hasTable("pnl_settings"))) {
    await knex.schema.createTable("pnl_settings", (t) => {
      id(t);
      t.string("ownerAdminId", 36).notNullable().unique();
      t.json("categoryProgrammes").nullable();
      t.json("overheadSplit").nullable();
      timestamps(t);
    });
  }
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists("pnl_settings");
  await knex.schema.dropTableIfExists("org_cost_schedules");
  await knex.schema.dropTableIfExists("org_cost_files");
  await knex.schema.dropTableIfExists("org_costs");
};
