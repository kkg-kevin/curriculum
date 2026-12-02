const { z } = require("zod");

// hub_usage (a non-school hub billing a learner for logged space visits, see the hub-visits
// module) is included here so createInvoiceSchema's zod enum accepts it on the wire, but
// billing.service.js's createInvoice explicitly rejects it — it's the one type never created
// through this generic route, only via hub-visit.service.js's generateCharges.
const invoiceTypes = ["hub_subscription", "learner_term", "course_module", "bootcamp", "hub_usage", "home_learning", "pathway"];
const invoiceStatus = ["draft", "issued", "partially_paid", "paid", "overdue", "cancelled", "void"];

const invoiceItemSchema = z.object({
  description: z.string().trim().min(1).max(255),
  quantity: z.coerce.number().positive().default(1),
  unitAmount: z.coerce.number().nonnegative(),
  learnerId: z.string().optional().nullable(),
  courseId: z.string().optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional().nullable(),
});

const createInvoiceSchema = z.object({
  hubId: z.string().min(1),
  invoiceType: z.enum(invoiceTypes),
  classId: z.string().optional().nullable(),
  pricingMode: z.enum(["flat", "per_learner"]).optional().default("flat"),
  unitAmount: z.coerce.number().positive().optional().nullable(),
  learnerId: z.string().optional().nullable(),
  payerUserId: z.string().optional().nullable(),
  payerHubId: z.string().optional().nullable(),
  periodStart: z.string().optional().nullable(),
  periodEnd: z.string().optional().nullable(),
  periodLabel: z.string().max(100).optional().nullable(),
  dueAt: z.string().optional().nullable(),
  discount: z.coerce.number().nonnegative().default(0),
  notes: z.string().max(2000).optional().nullable(),
  items: z.array(invoiceItemSchema).min(1).max(100),
  // What the invoice was for (Profit & loss — profit-loss/pnl.links.js); left out, it is worked out.
  linkType: z.string().max(30).optional().nullable(),
  linkId: z.string().max(36).optional().nullable(),
});

const updateInvoiceSchema = z.object({
  dueAt: z.string().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  discount: z.coerce.number().nonnegative().optional(),
});

// What an invoice was for, set or changed by hand (PUT /api/billing/:id/link); linkType null clears it.
const invoiceLinkSchema = z.object({
  linkType: z.string().max(30).nullable(),
  linkId: z.string().max(36).optional().nullable(),
});

const recordPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  idempotencyKey: z.string().trim().min(8).max(100).optional().nullable(),
  paymentMethod: z.enum(["cash", "bank_transfer", "mpesa_manual", "cheque", "card_manual", "other"]).default("cash"),
  providerReference: z.string().max(120).optional().nullable(),
  paymentDate: z.string().optional().nullable(),
  notes: z.string().max(255).optional().nullable(),
});

// An invoice's payment schedule (billing.instalments.js): a plan by its key (from `startDate`), the
// parts typed by hand, or neither to remove it. The parts must add up to the total (checked in the
// service, where the total is known).
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date");
const setInstalmentsSchema = z.object({
  planKey: z.string().trim().max(40).optional().nullable(),
  startDate: isoDate.optional().nullable(),
  instalments: z.array(z.object({
    label: z.string().trim().max(80).optional().default(""),
    amount: z.coerce.number().positive("Each payment needs an amount above 0"),
    dueDate: isoDate,
  })).max(24, "A schedule has at most 24 payments").optional().default([]),
});

const statementQuerySchema = z.object({
  from: z.string().optional().nullable(),
  to: z.string().optional().nullable(),
});

const bulkInvoicePreviewSchema = z.object({
  hubId: z.string().min(1),
  scopeType: z.enum(["hub", "class", "learners"]),
  classId: z.string().optional().nullable(),
  learnerIds: z.array(z.string()).max(500).optional().default([]),
  invoiceType: z.enum(["learner_term", "course_module", "bootcamp"]),
  periodLabel: z.string().max(100).optional().nullable(),
});

const bulkInvoiceCreateSchema = bulkInvoicePreviewSchema.extend({
  description: z.string().trim().min(1).max(255),
  unitAmount: z.coerce.number().positive(),
  dueAt: z.string().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

module.exports = { invoiceTypes, invoiceStatus, invoiceLinkSchema, createInvoiceSchema, updateInvoiceSchema, recordPaymentSchema, setInstalmentsSchema, bulkInvoicePreviewSchema, bulkInvoiceCreateSchema, statementQuerySchema };
