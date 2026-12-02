// Profit & loss (2 Dec 2026, modules/profit-loss/): an invoice can say what it was for, the same
// way an expense line does (expenses/expense.links.js), so money in and money out land on the same
// record — a hub's training invoice and the transport claimed for it, say.
//   billing_invoices.linkType   the kind of record (household, club, class, hub, mentor_booking,
//                               bootcamp, competition, general_event), or "general" for income not
//                               tied to one record
//   billing_invoices.linkId     the record's id (null for "general")
//   billing_invoices.linkLabel  its name when linked, kept so it still reads after a rename
// Left empty, the P&L works out what the invoice was for from its type and the records behind it.
exports.up = async function up(knex) {
  const add = async (column, build) => {
    if (!(await knex.schema.hasColumn("billing_invoices", column))) await knex.schema.alterTable("billing_invoices", build);
  };
  await add("linkType", (t) => { t.string("linkType", 30).nullable(); });
  await add("linkId", (t) => { t.string("linkId", 36).nullable(); });
  await add("linkLabel", (t) => { t.string("linkLabel", 255).nullable(); });
  const indexes = await knex.raw("SHOW INDEX FROM billing_invoices WHERE Key_name = 'billing_invoices_link_index'");
  if (!indexes[0].length) {
    await knex.schema.alterTable("billing_invoices", (t) => { t.index(["linkType", "linkId"], "billing_invoices_link_index"); });
  }
};

exports.down = async function down(knex) {
  await knex.schema.alterTable("billing_invoices", (t) => {
    t.dropIndex(["linkType", "linkId"], "billing_invoices_link_index");
    t.dropColumn("linkType");
    t.dropColumn("linkId");
    t.dropColumn("linkLabel");
  });
};
