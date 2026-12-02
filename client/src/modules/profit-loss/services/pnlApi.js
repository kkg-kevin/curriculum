import api from "../../../services/api";
import { LINK_PATHS } from "../../expenses/services/expensesApi";
import { prepareImageForUpload } from "../../../utils/imageResize";

const BASE = "/api/profit-loss";
const data = (r) => r.data.data;
const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));

// Finance → Profit & loss (server: modules/profit-loss/). Read only; every figure is worked out from
// the records. Filters: period | from + to, basis (earned | cash), hubId.
export const pnlApi = {
  summary: (params) => api.get(`${BASE}/summary`, { params: clean(params) }).then(data),
  programme: (key, params) => api.get(`${BASE}/programmes/${key}`, { params: clean(params) }).then(data),
  lines: (params) => api.get(`${BASE}/lines`, { params: clean(params) }).then(data),
  record: (type, id) => api.get(`${BASE}/records/${type}/${encodeURIComponent(id)}`).then(data),
  exportCsv: (params) => api.get(`${BASE}/export.csv`, { params: clean(params), responseType: "blob", timeout: 60000 }).then((r) => r.data),
  // Phase 2: costs paid directly, regular costs, settings.
  linkTypes: () => api.get(`${BASE}/link-types`).then(data),
  settings: () => api.get(`${BASE}/settings`).then(data),
  saveSettings: (body) => api.put(`${BASE}/settings`, body).then(data),
  costs: (params) => api.get(`${BASE}/costs`, { params: clean(params) }).then(data),
  cost: (id) => api.get(`${BASE}/costs/${id}`).then(data),
  createCost: (body) => api.post(`${BASE}/costs`, body).then(data),
  updateCost: (id, body) => api.put(`${BASE}/costs/${id}`, body).then(data),
  markPaid: (id, body) => api.put(`${BASE}/costs/${id}/paid`, body).then(data),
  deleteCost: (id) => api.delete(`${BASE}/costs/${id}`).then(data),
  schedules: () => api.get(`${BASE}/schedules`).then(data),
  createSchedule: (body) => api.post(`${BASE}/schedules`, body).then(data),
  updateSchedule: (id, body) => api.put(`${BASE}/schedules/${id}`, body).then(data),
  stopSchedule: (id) => api.put(`${BASE}/schedules/${id}/stop`).then(data),
  deleteSchedule: (id) => api.delete(`${BASE}/schedules/${id}`).then(data),
  // Proof: a photo (shrunk in the browser when large) or a PDF, up to 10 MB — private, fetched as a blob.
  uploadProof: async (file) => {
    const isImage = /^image\/(jpeg|png|webp|gif)$/.test(file.type);
    const ok = isImage || /^(image\/hei[cf]|application\/pdf)$/.test(file.type) || /\.(pdf|heic|heif)$/i.test(file.name);
    if (!ok) throw new Error(`${file.name}: proof must be a photo (JPG, PNG, WEBP, HEIC) or a PDF.`);
    const prepared = isImage ? await prepareImageForUpload(file) : file;
    if (prepared.size > 10 * 1024 * 1024) throw new Error(`${file.name} is larger than 10 MB.`);
    const form = new FormData();
    form.append("file", prepared, file.name);
    return api.post(`${BASE}/costs/files`, form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 2 * 60 * 1000 }).then(data);
  },
  fileBlob: (id) => api.get(`${BASE}/costs/files/${id}`, { responseType: "blob" }).then((r) => r.data),
  // Phase 3: by hub, trends, budgets.
  hubs: (params) => api.get(`${BASE}/hubs`, { params: clean(params) }).then(data),
  trends: (params) => api.get(`${BASE}/trends`, { params: clean(params) }).then(data),
  templates: () => api.get(`${BASE}/templates`).then(data),
  saveTemplate: (programme, body) => api.put(`${BASE}/templates/${programme}`, body).then(data),
  budgets: () => api.get(`${BASE}/budgets`).then(data),
  budget: (type, id) => api.get(`${BASE}/budgets/${type}/${encodeURIComponent(id)}`).then(data),
  saveBudget: (type, id, body) => api.put(`${BASE}/budgets/${type}/${encodeURIComponent(id)}`, body).then(data),
  deleteBudget: (type, id) => api.delete(`${BASE}/budgets/${type}/${encodeURIComponent(id)}`).then(data),
  // What an invoice was for (Billing — needs Billing → Edit).
  invoiceLinkTypes: () => api.get("/api/billing/link-types").then(data),
  setInvoiceLink: (invoiceId, body) => api.put(`/api/billing/${invoiceId}/link`, body).then(data),
};

export const PERIODS = [
  { key: "month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "quarter", label: "This quarter" },
  { key: "last_quarter", label: "Last quarter" },
  { key: "year", label: "This year" },
  { key: "last_year", label: "Last year" },
  { key: "12_months", label: "Last 12 months" },
  { key: "all", label: "All time" },
  { key: "custom", label: "Choose dates…" },
];

export const BASIS = {
  earned: { label: "Earned", help: "Invoices on the day they're issued; costs when they're approved or happen." },
  cash: { label: "Cash", help: "Money actually received and paid out, on the day it moved." },
};

export const KIND_LABELS = {
  invoices: "Invoice", payments: "Payment received", refunds: "Refund",
  teaching: "Teaching pay", mentor_pay: "Mentor pay", hub_shares: "Partner hub's share", commissions: "Affiliate commission", expenses: "Expense claim", direct: "Cost paid directly",
};

// What each programme's records are called.
export const RECORD_NOUN = {
  bootcamp: "Bootcamp run", training: "Bootcamp run", home_learning: "Family", tech_club: "Family", pathway: "Pathway",
  mentor: "Mentor", competition: "Competition", event: "Event", hubs: "Hub / school", store: "Store", credits: "Credits",
  other: "Income", overheads: "Part", unlinked: "Line",
};

// "Not one particular …" for lines of a programme that name no single record.
export const NO_RECORD = {
  bootcamp: "Bootcamps (not one run)", training: "Training (not one run)", home_learning: "Home Learning (not one family)",
  tech_club: "Tech Clubs (not one family)", pathway: "Pathways (not one pathway)", mentor: "Mentor sessions (no mentor)",
  competition: "Competitions (not one)", event: "Events (not one)", hubs: "Schools & hubs (not one)", store: "All store orders",
  credits: "Family credits bought", other: "Other income", overheads: "Overheads", unlinked: "Not linked to anything",
};

// Where a record opens in the admin app.
export function recordPath(recordType, recordId) {
  if (!recordId) return null;
  if (recordType === "teacher") return `/teachers/${recordId}/view`;
  return LINK_PATHS[recordType]?.(recordId) || null;
}

// Where the line's own record (the invoice, claim, booking…) opens.
export function sourcePath(source) {
  if (!source?.id) return null;
  switch (source.type) {
    case "invoice": return `/billing/${source.id}`;
    case "teacher_claim": return `/billing/claims/${source.id}`;
    case "expense": return `/expenses?tab=all&claim=${source.id}`;
    case "mentor_booking": return `/mentor-bookings/${source.id}`;
    case "commission": return "/affiliates?tab=commissions";
    case "org_cost": return `/profit-loss?tab=costs&cost=${source.id}`;
    default: return null;
  }
}

export const ksh = (n) => `KSh ${Math.round(Number(n) || 0).toLocaleString("en-KE")}`;
export const kshSigned = (n) => `${Number(n) < 0 ? "−" : ""}${ksh(Math.abs(Number(n) || 0))}`;
export const kshShort = (n) => {
  const v = Math.abs(Number(n) || 0);
  const s = v >= 1e6 ? `${(v / 1e6).toFixed(1).replace(/\.0$/, "")}M` : v >= 1e4 ? `${Math.round(v / 1e3)}K` : Math.round(v).toLocaleString("en-KE");
  return `${Number(n) < 0 ? "−" : ""}${s}`;
};
export const marginText = (m) => (m == null ? "No money in" : `${m.toLocaleString("en-KE")}%`);
export const prettyDay = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
export const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

// Programmes a cost can be put on as a whole (org-cost.rules.js's PLACEABLE), and those that can
// carry a share of overheads.
export const PLACEABLE = [
  { key: "bootcamp", label: "Bootcamps" }, { key: "training", label: "Training (TOT)" }, { key: "home_learning", label: "Home Learning" },
  { key: "tech_club", label: "Tech Clubs" }, { key: "pathway", label: "Pathways" }, { key: "mentor", label: "Mentor sessions" },
  { key: "competition", label: "Competitions" }, { key: "event", label: "Events" }, { key: "hubs", label: "Schools & hubs" },
  { key: "store", label: "Store" }, { key: "overheads", label: "Overheads (the whole organisation)" },
];
export const SHARE_TARGETS = PLACEABLE.filter((p) => p.key !== "overheads");
export const FREQUENCIES = { weekly: "Every week", monthly: "Every month", quarterly: "Every 3 months", yearly: "Every year" };
export const PAY_METHODS = { mpesa: "M-Pesa", bank: "Bank transfer", cash: "Cash", card: "Card", other: "Other" };

// Records that can have a budget (pnl.budget.rules.js's RECORD_TYPES).
export const BUDGET_RECORD_TYPES = ["bootcamp", "competition", "general_event", "hub", "household", "club"];
export const QUANTITY_WORD = { learners: "learners", sessions: "sessions", days: "days" };
