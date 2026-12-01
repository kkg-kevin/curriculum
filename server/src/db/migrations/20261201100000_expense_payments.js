const { id, fk, timestamps } = require("../helpers");
const crypto = require("crypto");

// Reimbursement records: a claim can be paid in several transfers. The claim keeps its existing
// payment columns for compatibility; this table is the full payment history.
exports.up = async function up(knex) {
  if (!(await knex.schema.hasTable("expense_payments"))) {
    await knex.schema.createTable("expense_payments", (table) => {
      id(table);
      fk(table, "claimId").notNullable();
      fk(table, "ownerAdminId").notNullable();
      table.decimal("amount", 12, 2).notNullable();
      table.datetime("paidAt").notNullable();
      fk(table, "paidBy").nullable();
      table.string("paidByName", 150).nullable();
      table.string("paymentMethod", 20).notNullable();
      table.string("paymentReference", 120).nullable();
      table.text("paymentNote").nullable();
      timestamps(table);
      table.index("claimId");
      table.index(["ownerAdminId", "paidAt"]);
    });
  }

  // Preserve the existing one-time payment details as a first history record.
  const existing = await knex("expense_payments").pluck("claimId");
  const recorded = new Set(existing);
  const paidClaims = (await knex("expense_claims").where({ status: "paid" }).whereNotNull("paidAt"))
    .filter((claim) => !recorded.has(claim.id));
  if (paidClaims.length) {
    const rows = paidClaims.map((claim) => ({
        id: crypto.randomUUID(),
        claimId: claim.id,
        ownerAdminId: claim.ownerAdminId,
        amount: claim.approvedAmount ?? claim.totalAmount,
        paidAt: claim.paidAt,
        paidBy: claim.paidBy || null,
        paidByName: claim.paidByName || null,
        paymentMethod: claim.paymentMethod || "other",
        paymentReference: claim.paymentReference || null,
        paymentNote: claim.paymentNote || null,
        createdAt: claim.paidAt,
        updatedAt: claim.paidAt,
      }));
    for (let i = 0; i < rows.length; i += 500) await knex("expense_payments").insert(rows.slice(i, i + 500));
  }
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists("expense_payments");
};
