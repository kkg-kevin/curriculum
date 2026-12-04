import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AccountBalance as AccountBalanceIcon, Add as AddIcon, CancelOutlined as CancelOutlinedIcon, DescriptionOutlined as DescriptionOutlinedIcon, EventNote as EventNoteIcon, FactCheck as FactCheckIcon, ShoppingBag as ShoppingBagIcon, Groups as GroupsIcon, Inventory2 as Inventory2Icon, Paid as PaidIcon, PhoneIphone as PhoneIphoneIcon, RequestQuote as RequestQuoteIcon, ReceiptLong as ReceiptLongIcon, Search as SearchIcon, Send as SendIcon, School as SchoolIcon, ViewList as ViewListIcon } from "@mui/icons-material";
import { useAuth } from "../../../context/AuthContext";
import { useAllLearningHubsQuery } from "../../learning-hubs/hooks/useLearningHub";
import { learnerApi } from "../../learners/services/learnerApi";
import { useCoursesQuery } from "../../courses/hooks/useCourse";
import { useBulkInvoicePreview, useCancelInvoice, useCreateBulkInvoices, useCreateInvoice, useIssueInvoice, useInvoicesQuery, useReceiptsQuery, useCustomersQuery } from "../hooks/useBilling";
import { classApi } from "../../classes/services/classApi";
import { useItems } from "../../settings/items/hooks/useItems";
import { invoicePriceOf } from "../../settings/items/constants";
import HubFinanceTab from "../../hub-visits/components/HubFinanceTab";
import { inputStyle, buttonStyle, formatMoney, formatDate, rowHoverHandlers } from "../components/shared";
import StatusPill, { TYPE_LABELS, TYPE_HELP, STATUS_LABELS } from "../components/StatusPill";
import { InvoiceSourceLine, SOURCES, sourceKey } from "../components/invoiceSource";
import { LoadingState, EmptyState } from "../components/PageStates";
import Pagination from "../components/Pagination";
import { KindPill, KindSwitch, CUSTOMER_KINDS, matchesKind } from "../components/customerKind";
import PackagesPanel from "../components/PackagesPanel";
import MpesaPanel from "../components/MpesaPanel";
import PaymentNoticesPanel from "../components/PaymentNoticesPanel";
import OrdersPanel from "../components/OrdersPanel";
import ClaimsReviewPage from "../../claims/pages/ClaimsReviewPage";
import { can, canViewAny, isStaff } from "../../../hooks/usePermissions";
import { Tabs } from "../../../components/ui/TabBar";
import { familyBillingBase } from "../utils/familyBillingBase";
import { isParentUser } from "../../parent/parentPaths";
import ParentInvoices from "../../parent/components/ParentInvoices";
import LinkPicker from "../../expenses/components/LinkPicker";
import { useInvoiceLinkTypes } from "../../profit-loss/components/InvoiceLinkCard";

const INVOICES_PER_PAGE = 8;
const RECENT_RECEIPTS_COUNT = 5;

function Field({ label, children }) { return <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 700, color: "#374151" }}>{label}{children}</label>; }

const ADMIN_TABS = [
  { key: "customers", label: "Customers", icon: GroupsIcon },
  { key: "invoices", label: "Invoices", icon: ReceiptLongIcon },
  { key: "payments", label: "Payments", icon: PaidIcon },
  // What families bought on the website — Store goods and Projects.
  { key: "orders", label: "Orders", icon: ShoppingBagIcon },
  // Families' "I've paid" from the website's Payment step (M-Pesa code, bank, cheque, cash).
  { key: "confirm", label: "To confirm", icon: FactCheckIcon },
  // M-Pesa payments into the Paybill, and the ones waiting to be matched to an invoice.
  { key: "mpesa", label: "M-Pesa", icon: PhoneIphoneIcon },
  // Home Learning packages — created and priced here; the Home Learning page picks from them.
  { key: "packages", label: "Packages", icon: Inventory2Icon },
  // Educator claims (modules/claims/) — payment requests from educators, reviewed and paid here.
  { key: "claims", label: "Educator Claims", icon: RequestQuoteIcon },
];

const CLAIM_MODULES = ["claims", "claims-approval"];
const tabButtonStyle = (active) => ({ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 16px", border: 0, borderBottom: `2px solid ${active ? "#25476a" : "transparent"}`, background: "transparent", color: active ? "#25476a" : "#6B7280", fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" });

// What /billing shows. For everyone but staff that is the Billing page itself (whose admin tabs
// include Educator Claims). A staff member's access is per module, and reviewing claims is its
// own permission, separate from Billing:
//   claims only        → just the claims
//   billing and claims → Billing, with Educator Claims as a tab beside it
//   billing only       → Billing, as before
export default function BillingHome() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const seesClaims = isStaff(user) && canViewAny(user, CLAIM_MODULES);
  if (!seesClaims) return <BillingPage />;
  if (!can(user, "billing")) return <ClaimsReviewPage />;

  const onClaims = searchParams.get("tab") === "claims";
  const show = (key) => setSearchParams(key === "claims" ? { tab: "claims" } : {}, { replace: true });
  return (
    <div style={{ fontFamily: "Inter, sans-serif" }}>
      <div style={{ display: "flex", gap: 4, marginBottom: 16, borderBottom: "1px solid #E5E7EB", flexWrap: "wrap" }}>
        <button type="button" onClick={() => show("billing")} style={tabButtonStyle(!onClaims)}><ReceiptLongIcon sx={{ fontSize: 17 }} /> Billing</button>
        <button type="button" onClick={() => show("claims")} style={tabButtonStyle(onClaims)}><RequestQuoteIcon sx={{ fontSize: 17 }} /> Educator Claims</button>
      </div>
      {onClaims ? <ClaimsReviewPage /> : <BillingPage />}
    </div>
  );
}

// The "Bill from item" options, grouped the way Settings → Items is: Services, then Goods.
function ItemOptions({ items }) {
  const label = (item) => {
    const price = invoicePriceOf(item);
    return `${item.name}${price !== null ? ` · KES ${price.toLocaleString()}` : ""}`;
  };
  return [["service", "Services"], ["goods", "Goods"]].map(([kind, groupLabel]) => {
    const group = items.filter((item) => (item.kind || "service") === kind);
    if (group.length === 0) return null;
    return <optgroup key={kind} label={groupLabel}>{group.map((item) => <option key={item.id} value={item.id}>{label(item)}</option>)}</optgroup>;
  });
}

function BillingPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isLearner = user?.role === "learner";
  const isAdmin = user?.role === "admin";
  const { data: linkTypes = [] } = useInvoiceLinkTypes(isAdmin);
  const isSchoolLogin = user?.role === "school";
  const receiptsBasePath = isLearner ? `${familyBillingBase(user)}/receipts` : user?.role === "school" ? "/school-portal/billing/receipts" : "/billing/receipts";
  const statementBasePath = isLearner ? `${familyBillingBase(user)}/statement` : user?.role === "school" ? "/school-portal/billing/statements" : "/billing/statements";
  const [searchParams, setSearchParams] = useSearchParams();
  // Admin billing is split into Customers | Invoices | Payments tabs (driven by ?tab= so a link
  // from the customer page can deep-link to a tab). Other roles keep the single-view layout.
  const activeTab = isAdmin ? (ADMIN_TABS.some((t) => t.key === searchParams.get("tab")) ? searchParams.get("tab") : "customers") : null;
  const setActiveTab = (key) => setSearchParams((prev) => { const next = new URLSearchParams(prev); next.set("tab", key); if (key !== "invoices") next.delete("hub"); return next; }, { replace: true });
  const hubParam = searchParams.get("hub");
  // Business (B2B) or Families (B2C), across Customers, Invoices and Payments (admin).
  const kind = isAdmin && ["b2b", "b2c"].includes(searchParams.get("kind")) ? searchParams.get("kind") : "all";
  const setKind = (next) => setSearchParams((prev) => { const p = new URLSearchParams(prev); if (next === "all") p.delete("kind"); else p.set("kind", next); return p; }, { replace: true });
  const { data: invoicesData, isLoading: invoicesLoading } = useInvoicesQuery();
  const { data: customersData } = useCustomersQuery({ enabled: isAdmin });
  const allCustomers = customersData?.data || [];
  const customers = allCustomers.filter((c) => matchesKind(kind, c.kind));
  const { data: hubsData } = useAllLearningHubsQuery({ includeDrafts: true });
  const hubs = hubsData?.data || [];
  const [hubId, setHubId] = useState(hubParam || "");
  const selectedHubId = isAdmin ? hubId : hubs[0]?.id || "";
  // A "school"-role login's own hub isn't always a school — the same login mechanism sets up a
  // portal account for any hub type (see LearningHubForm.jsx's PasswordField). A non-school hub
  // has no learners to invoice tuition/materials for; it bills for SPACE USAGE instead, via the
  // existing hub-visits "Generate charges" flow (see HubFinanceTab, reused as-is from the admin's
  // own hub view page). Tuition invoicing (this page's "Create learner invoices" form + generic
  // invoice list) stays exactly as it is for an actual school hub and for admin.
  const selectedHub = isSchoolLogin ? hubs[0] || null : null;
  const isNonSchoolHub = isSchoolLogin && selectedHub && selectedHub.hubType !== "school";
  const { data: learnersData } = useQuery({
    queryKey: ["billing", "learners", selectedHubId],
    queryFn: () => learnerApi.getAll({ schoolId: selectedHubId }),
    enabled: !!selectedHubId && !isLearner,
  });
  const learners = learnersData?.data || [];
  const { data: classesData } = useQuery({
    queryKey: ["billing", "classes", selectedHubId],
    queryFn: () => classApi.getAll({ schoolId: selectedHubId }),
    enabled: !!selectedHubId && !isLearner,
  });
  const classes = classesData?.data || [];
  const activeClasses = useMemo(() => classes.filter((cls) => cls.status === "active"), [classes]);
  const { data: coursesData } = useCoursesQuery();
  const courses = coursesData?.data || [];
  const { data: catalogItems = [] } = useItems();
  const [invoiceType, setInvoiceType] = useState(isAdmin ? "hub_subscription" : "learner_term");
  const [learnerId, setLearnerId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [itemPick, setItemPick] = useState("");
  const [periodLabel, setPeriodLabel] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [notes, setNotes] = useState("");
  // What the invoice is for (Profit & loss) — optional; left empty it counts under the hub billed.
  const [invoiceLink, setInvoiceLink] = useState({ linkType: null, linkId: null, linkLabel: null });
  const { mutate: createInvoice, isPending: creating } = useCreateInvoice();
  const { mutate: issueInvoice } = useIssueInvoice();
  const { mutate: cancelInvoice } = useCancelInvoice();
  const allInvoices = invoicesData?.data || [];
  const invoices = isAdmin ? allInvoices.filter((invoice) => matchesKind(kind, invoice.customerKind)) : allInvoices;
  const { data: receiptsData } = useReceiptsQuery();
  const recentReceipts = (receiptsData?.data || []).filter((receipt) => !isAdmin || matchesKind(kind, receipt.invoice?.customerKind)).slice(0, RECENT_RECEIPTS_COUNT);
  // ?q= prefills the search — a family customer with no login opens their invoices this way.
  const [search, setSearch] = useState(searchParams.get("q") || "");
  const [statusFilter, setStatusFilter] = useState("all");
  // Where invoices came from (a tab per source) and which school — so a long mixed list can be
  // narrowed to, say, one hub's usage invoices.
  const [sourceFilter, setSourceFilter] = useState("all");
  const [schoolFilter, setSchoolFilter] = useState("all");
  const [invoicePage, setInvoicePage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  // A "?hub=" deep-link from the customer page lands on the Invoices tab with that hub
  // preselected and the create form open.
  useEffect(() => { if (hubParam) { setHubId(hubParam); setShowForm(true); } }, [hubParam]);
  const [hubBillingMode, setHubBillingMode] = useState("group");
  const [adminScope, setAdminScope] = useState("hub");
  const [adminClassId, setAdminClassId] = useState("");
  const [bulkScope, setBulkScope] = useState("class");
  const [bulkClassId, setBulkClassId] = useState("");
  const [bulkType, setBulkType] = useState("learner_term");
  const [bulkDescription, setBulkDescription] = useState("");
  const [bulkAmount, setBulkAmount] = useState("");
  const [bulkItemPick, setBulkItemPick] = useState("");
  const [bulkPeriod, setBulkPeriod] = useState("");
  const [bulkDueAt, setBulkDueAt] = useState("");
  const [bulkPreview, setBulkPreview] = useState(null);
  const { mutate: previewBulk, isPending: previewing } = useBulkInvoicePreview();
  const { mutate: createBulk, isPending: creatingBulk } = useCreateBulkInvoices();

  // The schools invoices are for, for the school filter.
  const invoiceSchools = useMemo(() => {
    const byId = new Map();
    for (const invoice of invoices) {
      const id = invoice.hubId || invoice.payerHubId;
      if (id && !byId.has(id)) byId.set(id, invoice.source?.hubName || "School");
    }
    return [...byId.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [invoices]);
  const inSchool = (invoice) => schoolFilter === "all" || (invoice.hubId || invoice.payerHubId) === schoolFilter;
  // Each source tab's count and what's still owed on it, within the school picked.
  const sourceCounts = useMemo(() => {
    const out = { all: { count: 0, due: 0 } };
    for (const invoice of invoices) {
      if (!inSchool(invoice)) continue;
      const key = sourceKey(invoice);
      const due = ["issued", "partially_paid", "overdue"].includes(invoice.status) ? Number(invoice.amountDue || 0) : 0;
      out[key] = out[key] || { count: 0, due: 0 };
      out[key].count += 1; out[key].due += due;
      out.all.count += 1; out.all.due += due;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, schoolFilter]);
  const filteredInvoices = useMemo(() => {
    const query = search.trim().toLowerCase();
    return invoices.filter((invoice) => {
      const matchesStatus = statusFilter === "all" || invoice.status === statusFilter;
      const matchesSource = sourceFilter === "all" || sourceKey(invoice) === sourceFilter;
      const matchesSearch = !query || `${invoice.invoiceNumber} ${TYPE_LABELS[invoice.invoiceType]} ${invoice.billTo?.name || ""} ${invoice.billTo?.email || ""} ${invoice.source?.from || ""}`.toLowerCase().includes(query);
      return matchesStatus && matchesSource && inSchool(invoice) && matchesSearch;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, search, statusFilter, sourceFilter, schoolFilter]);
  useEffect(() => { setInvoicePage(1); }, [search, statusFilter, sourceFilter, schoolFilter]);
  const invoicePageCount = Math.max(1, Math.ceil(filteredInvoices.length / INVOICES_PER_PAGE));
  const pagedInvoices = useMemo(() => filteredInvoices.slice((invoicePage - 1) * INVOICES_PER_PAGE, invoicePage * INVOICES_PER_PAGE), [filteredInvoices, invoicePage]);
  const invoiceStats = useMemo(() => ({
    total: invoices.length,
    outstanding: invoices.filter((invoice) => ["issued", "partially_paid", "overdue"].includes(invoice.status)).reduce((sum, invoice) => sum + Number(invoice.amountDue || 0), 0),
    paid: invoices.filter((invoice) => invoice.status === "paid").reduce((sum, invoice) => sum + Number(invoice.total || 0), 0),
    overdue: invoices.filter((invoice) => invoice.status === "overdue").length,
  }), [invoices]);
  const adminLearnerCount = useMemo(() => {
    if (!isAdmin) return 0;
    return new Set(learners.filter((learner) => (learner.accountStatus || "active") === "active" && (learner.status || "active") === "active" && (adminScope === "hub" || learner.classId === adminClassId)).map((learner) => learner.id)).size;
  }, [adminClassId, adminScope, isAdmin, learners]);
  // Items whose invoiceType tag matches the currently selected type, plus untagged ("Any") ones —
  // a fill-helper, not a hard link: picking one just prefills description/amount, both stay editable.
  const itemsForType = useMemo(() => catalogItems.filter((item) => !item.invoiceType || item.invoiceType === invoiceType), [catalogItems, invoiceType]);
  const itemsForBulkType = useMemo(() => catalogItems.filter((item) => !item.invoiceType || item.invoiceType === bulkType), [catalogItems, bulkType]);
  // Settings → Items: Goods and Services both prefill here. A Goods item with no invoice price
  // falls back to its website price (see invoicePriceOf).
  const pickItem = (id) => {
    setItemPick(id);
    const item = catalogItems.find((i) => i.id === id);
    if (item) { setDescription(item.name); const price = invoicePriceOf(item); if (price !== null) setAmount(String(price)); }
  };
  const pickBulkItem = (id) => {
    setBulkItemPick(id);
    const item = catalogItems.find((i) => i.id === id);
    if (item) { setBulkDescription(item.name); const price = invoicePriceOf(item); if (price !== null) setBulkAmount(String(price)); }
  };

  const submit = (event) => {
    event.preventDefault();
    if (!selectedHubId || !description || !amount) return;
    createInvoice({
      hubId: selectedHubId,
      invoiceType,
      classId: isAdmin && adminScope === "class" ? adminClassId : null,
      pricingMode: isAdmin ? "per_learner" : "flat",
      unitAmount: isAdmin ? Number(amount) : null,
      learnerId: invoiceType === "hub_subscription" ? null : learnerId,
      periodLabel: periodLabel || null,
      dueAt: dueAt || null,
      notes: notes || null,
      ...(isAdmin && invoiceLink.linkType && (invoiceLink.linkType === "general" || invoiceLink.linkId) ? { linkType: invoiceLink.linkType, linkId: invoiceLink.linkId || null } : {}),
      items: [{ description, unitAmount: Number(amount), quantity: 1, learnerId: learnerId || null, courseId: invoiceType === "course_module" ? courseId || null : null }],
    }, { onSuccess: () => { setDescription(""); setAmount(""); setPeriodLabel(""); setDueAt(""); setNotes(""); setLearnerId(""); setCourseId(""); setInvoiceLink({ linkType: null, linkId: null, linkLabel: null }); } });
  };

  const [customerSearch, setCustomerSearch] = useState("");
  const filteredCustomers = useMemo(() => {
    const query = customerSearch.trim().toLowerCase();
    if (!query) return customers;
    return customers.filter((c) => `${c.name} ${c.email || ""}`.toLowerCase().includes(query));
  }, [customers, customerSearch]);
  const allReceipts = (receiptsData?.data || []).filter((receipt) => matchesKind(kind, receipt.invoice?.customerKind));
  const receivedTotal = allReceipts.reduce((sum, receipt) => sum + Number(receipt.amount || 0), 0);
  // How many of each kind the current tab lists, for the switch.
  const kindCounts = (rows, of) => ({ all: rows.length, b2b: rows.filter((r) => of(r) === "b2b").length, b2c: rows.filter((r) => of(r) === "b2c").length });
  const switchCounts = activeTab === "customers" ? kindCounts(allCustomers, (c) => c.kind)
    : activeTab === "payments" ? kindCounts(receiptsData?.data || [], (r) => r.invoice?.customerKind)
    : kindCounts(allInvoices, (i) => i.customerKind);
  // A business opens its customer page; a family their invoices (a statement only covers invoices
  // carrying their parent login, and a website sign-up's don't).
  const openCustomer = (customer) => {
    if (customer.kind === "b2b") return navigate(`/billing/customers/${customer.id}`);
    setSearch(customer.email || customer.name || "");
    navigate(`/billing?tab=invoices&kind=b2c&q=${encodeURIComponent(customer.email || customer.name || "")}`);
  };

  const bulkRequest = () => ({ hubId: selectedHubId, scopeType: bulkScope, classId: bulkScope === "class" ? bulkClassId : null, learnerIds: [], invoiceType: bulkType, periodLabel: bulkPeriod || null });
  const previewBulkInvoices = (event) => {
    event.preventDefault();
    previewBulk(bulkRequest(), { onSuccess: setBulkPreview });
  };
  const createBulkInvoices = () => {
    createBulk({ ...bulkRequest(), description: bulkDescription, unitAmount: Number(bulkAmount), dueAt: bulkDueAt || null }, { onSuccess: () => setBulkPreview(null) });
  };

  // A parent (the parent portal's Payments → Invoices): to pay first, then by child, in plain
  // words (4 Dec 2026). The same invoices, opening the same invoice pages.
  if (isParentUser(user)) return <ParentInvoices invoices={invoices} loading={invoicesLoading} />;

  return (
    <div style={{ fontFamily: "Inter, sans-serif", color: "#111827" }}>
      <div style={{ background: "linear-gradient(135deg, #142F4A 0%, #25476a 48%, #2e7db5 100%)", borderRadius: 18, padding: "26px 28px", marginBottom: 16, color: "#fff", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 20, flexWrap: "wrap" }}>
        <div><div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 6, color: "#9BD7F2", fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".08em" }}><ReceiptLongIcon sx={{ fontSize: 16 }} /> Finance workspace</div><h1 style={{ margin: 0, fontSize: 25, fontWeight: 900 }}>{isLearner ? "My invoices" : "Billing"}</h1><p style={{ margin: "6px 0 0", fontSize: 13, color: "rgba(255,255,255,.75)" }}>{user?.learningAsEducator ? "Your training invoices and receipts." : isLearner ? "Review invoices assigned to your parent account." : isNonSchoolHub ? "Log space visits and bill learners for usage." : "Create, issue, and track hub and learner invoices."}</p></div>
        {!isLearner && !isNonSchoolHub && (!isAdmin || activeTab === "invoices") && <button type="button" onClick={() => setShowForm((value) => !value)} style={{ ...buttonStyle, background: "#feb139", color: "#17304B", display: "inline-flex", alignItems: "center", gap: 7 }}><AddIcon sx={{ fontSize: 18 }} />{showForm ? "Hide invoice form" : "Create invoice"}</button>}
      </div>

      {isAdmin && (
        <div style={{ marginBottom: 16 }}>
          <Tabs label="Billing" tabs={ADMIN_TABS} value={activeTab} onChange={setActiveTab} />
        </div>
      )}

      {isAdmin && ["customers", "invoices", "payments"].includes(activeTab) && <KindSwitch value={kind} onChange={setKind} counts={switchCounts} />}

      {!isAdmin && (
        <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
          <Link to={`${receiptsBasePath}`} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 8, border: "1px solid #E5E7EB", background: "#fff", color: "#25476a", fontSize: 13, fontWeight: 700, textDecoration: "none" }}><PaidIcon sx={{ fontSize: 16 }} /> Receipts</Link>
          {!user?.learningAsEducator && <Link to={`${statementBasePath}`} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 8, border: "1px solid #E5E7EB", background: "#fff", color: "#25476a", fontSize: 13, fontWeight: 700, textDecoration: "none" }}><AccountBalanceIcon sx={{ fontSize: 16 }} /> Statement of account</Link>}
        </div>
      )}

      {isAdmin && activeTab === "customers" && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 16 }}>
            {[
              { label: kind === "all" ? "All customers" : CUSTOMER_KINDS[kind].label, value: customers.length, icon: <GroupsIcon fontSize="small" />, color: "#25476a" },
              { label: "With a balance", value: customers.filter((c) => Number(c.balance) > 0).length, icon: <AccountBalanceIcon fontSize="small" />, color: "#C2410C" },
              { label: "Total outstanding", value: formatMoney(customers.reduce((sum, c) => sum + Number(c.balance || 0), 0)), icon: <EventNoteIcon fontSize="small" />, color: "#B91C1C" },
            ].map((stat) => <div key={stat.label} style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "center", gap: 11 }}><div style={{ width: 36, height: 36, borderRadius: 9, background: "#F1F7FB", color: stat.color, display: "flex", alignItems: "center", justifyContent: "center" }}>{stat.icon}</div><div><div style={{ fontSize: 18, fontWeight: 850, color: stat.color, fontVariantNumeric: "tabular-nums" }}>{stat.value}</div><div style={{ fontSize: 11, color: "#6B7280" }}>{stat.label}</div></div></div>)}
          </div>
          <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 14, overflow: "hidden" }}>
            <div style={{ padding: "16px 20px", borderBottom: "1px solid #EEF1F5", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div><h2 style={{ margin: 0, fontSize: 16 }}>Customers</h2><p style={{ margin: "4px 0 0", fontSize: 12, color: "#6B7280" }}>{filteredCustomers.length} of {customers.length} · {kind === "b2b" ? "learning hubs and schools you bill" : kind === "b2c" ? "parents, households and website buyers" : "everyone you bill"}</p></div>
              <label style={{ position: "relative" }}><SearchIcon sx={{ position: "absolute", left: 9, top: 8, fontSize: 16, color: "#9CA3AF" }} /><input aria-label="Search customers" value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="Search name or email" style={{ ...inputStyle, width: 220, paddingLeft: 30 }} /></label>
            </div>
            {filteredCustomers.length === 0 ? (
              <EmptyState icon={GroupsIcon} title={customers.length === 0 ? "No customers yet" : "No matching customers"} subtitle={customers.length === 0 ? (kind === "b2c" ? "Families appear here once they're invoiced." : "Customers appear here once they exist.") : "Try a different search term."} />
            ) : filteredCustomers.map((customer) => (
              <div key={customer.id} role="button" tabIndex={0} {...rowHoverHandlers} onClick={() => openCustomer(customer)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openCustomer(customer); } }} style={{ padding: "16px 20px", borderBottom: "1px solid #F3F4F6", display: "grid", gridTemplateColumns: "minmax(200px, 1.4fr) auto auto", alignItems: "center", gap: 16, cursor: "pointer", transition: "background .12s" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><strong style={{ fontSize: 13, color: "#111827" }}>{customer.name}</strong><KindPill kind={customer.kind} />{customer.kind === "b2c" && customer.invoiceTypes?.length > 0 && <span style={{ fontSize: 11, color: "#6B7280" }}>{customer.invoiceTypes.map((t) => TYPE_LABELS[t] || t).join(", ")}</span>}</div>
                  <div style={{ fontSize: 12, color: "#6B7280", marginTop: 6 }}>{customer.email || "No email"} <span style={{ color: "#CBD5E1" }}>·</span> {customer.invoiceCount} invoice{customer.invoiceCount === 1 ? "" : "s"}{customer.lastInvoiceAt && <> <span style={{ color: "#CBD5E1" }}>·</span> last {formatDate(customer.lastInvoiceAt)}</>}</div>
                </div>
                <div style={{ textAlign: "right" }}><div style={{ fontSize: 13, fontWeight: 800, color: "#25476a" }}>{formatMoney(customer.totalInvoiced)}</div><div style={{ fontSize: 11, color: "#6B7280", marginTop: 3 }}>invoiced</div></div>
                <div style={{ textAlign: "right", minWidth: 110 }}><div style={{ fontSize: 13, fontWeight: 800, color: Number(customer.balance) > 0 ? "#C2410C" : "#047857" }}>{formatMoney(customer.balance)}</div><div style={{ fontSize: 11, color: "#6B7280", marginTop: 3 }}>{Number(customer.balance) > 0 ? "outstanding" : "settled"}</div></div>
              </div>
            ))}
          </div>
        </>
      )}

      {isAdmin && activeTab === "payments" && (
        <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 14, overflow: "hidden" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid #EEF1F5", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div><h2 style={{ margin: 0, fontSize: 16 }}>Payments</h2><p style={{ margin: "4px 0 0", fontSize: 12, color: "#6B7280" }}>{allReceipts.length} payment{allReceipts.length === 1 ? "" : "s"} received{kind !== "all" ? ` from ${CUSTOMER_KINDS[kind].label.toLowerCase()}` : ""} · {formatMoney(receivedTotal)}</p></div>
            <Link to={receiptsBasePath} style={{ fontSize: 12, fontWeight: 700, color: "#25476a", textDecoration: "none" }}>Open receipts page →</Link>
          </div>
          {allReceipts.length === 0 ? (
            <EmptyState icon={PaidIcon} title="No payments yet" subtitle="Payments appear here once recorded against an invoice." />
          ) : allReceipts.map((receipt) => (
            <div key={receipt.id} role="button" tabIndex={0} {...rowHoverHandlers} onClick={() => navigate(`${receiptsBasePath}/${receipt.invoiceId}/${receipt.id}`)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); navigate(`${receiptsBasePath}/${receipt.invoiceId}/${receipt.id}`); } }} style={{ padding: "14px 20px", borderBottom: "1px solid #F3F4F6", display: "grid", gridTemplateColumns: "minmax(180px, 1fr) auto", alignItems: "center", gap: 16, cursor: "pointer", transition: "background .12s" }}>
              <div style={{ minWidth: 0 }}><div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><strong style={{ fontSize: 13, color: "#111827" }}>{receipt.receiptNumber}</strong><KindPill kind={receipt.invoice?.customerKind} />{receipt.billTo?.name && <span style={{ fontSize: 12, color: "#374151", fontWeight: 600 }}>{receipt.billTo.name}</span>}</div><div style={{ fontSize: 12, color: "#6B7280", marginTop: 3 }}>{receipt.invoice?.invoiceNumber || "—"} <span style={{ color: "#CBD5E1" }}>·</span> {(receipt.paymentMethod || receipt.provider || "").replaceAll("_", " ")} <span style={{ color: "#CBD5E1" }}>·</span> {formatDate(receipt.paidAt)}</div></div>
              <strong style={{ fontSize: 14, fontWeight: 850, color: "#047857" }}>{formatMoney(receipt.amount, receipt.invoice?.currency)}</strong>
            </div>
          ))}
        </div>
      )}

      {isAdmin && activeTab === "orders" && <OrdersPanel />}
      {isAdmin && activeTab === "confirm" && <PaymentNoticesPanel />}
      {isAdmin && activeTab === "mpesa" && <MpesaPanel />}
      {isAdmin && activeTab === "packages" && <PackagesPanel />}
      {isAdmin && activeTab === "packages" && <PackagesPanel programme="tech_club" />}
      {isAdmin && activeTab === "packages" && <PackagesPanel programme="pathway" />}
      {isAdmin && activeTab === "claims" && <ClaimsReviewPage embedded />}

      {isNonSchoolHub ? (
        // A non-school hub (co-working space, innovation lab, makerspace, tech club) bills for
        // SPACE USAGE, not tuition — reuses the same finance surface the admin's own hub view
        // page already offers for this hub type, so "log a visit" / "generate charges" work the
        // same way whether the admin or the hub's own login is the one doing it.
        <HubFinanceTab hubId={selectedHubId} learners={learners} spaces={selectedHub?.spaces || []} />
      ) : isAdmin && activeTab !== "invoices" ? null : (
      <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 16 }}>
        {[{ label: "All invoices", value: invoiceStats.total, icon: <ViewListIcon fontSize="small" />, color: "#25476a" }, { label: "Outstanding", value: formatMoney(invoiceStats.outstanding), icon: <AccountBalanceIcon fontSize="small" />, color: "#C2410C" }, { label: "Paid", value: formatMoney(invoiceStats.paid), icon: <PaidIcon fontSize="small" />, color: "#047857" }, { label: "Overdue", value: invoiceStats.overdue, icon: <EventNoteIcon fontSize="small" />, color: "#B91C1C" }].map((stat) => <div key={stat.label} style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "center", gap: 11 }}><div style={{ width: 36, height: 36, borderRadius: 9, background: "#F1F7FB", color: stat.color, display: "flex", alignItems: "center", justifyContent: "center" }}>{stat.icon}</div><div><div style={{ fontSize: 18, fontWeight: 850, color: stat.color, fontVariantNumeric: "tabular-nums" }}>{stat.value}</div><div style={{ fontSize: 11, color: "#6B7280" }}>{stat.label}</div></div></div>)}
      </div>

      {!isLearner && !isAdmin && showForm && <section style={{ background: "#F8FBFD", border: "1px solid #CFE7F3", borderRadius: 14, padding: 20, marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 18, flexWrap: "wrap" }}><div><h2 style={{ margin: 0, fontSize: 16, color: "#17304B" }}>Create learner invoices</h2><p style={{ margin: "5px 0 0", fontSize: 12, color: "#6B7280" }}>Choose whether to invoice one learner or a whole group. Group invoices remain separate for every parent.</p></div><AccountBalanceIcon sx={{ color: "#38aae1" }} /><div style={{ display: "flex", padding: 3, background: "#E8F3F8", borderRadius: 9, gap: 3, width: "100%", maxWidth: 330 }}><button type="button" onClick={() => setHubBillingMode("group")} style={{ flex: 1, padding: "8px 10px", border: 0, borderRadius: 7, background: hubBillingMode === "group" ? "#25476a" : "transparent", color: hubBillingMode === "group" ? "#fff" : "#25476a", fontSize: 12, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Invoice a group</button><button type="button" onClick={() => { setHubBillingMode("individual"); setBulkPreview(null); }} style={{ flex: 1, padding: "8px 10px", border: 0, borderRadius: 7, background: hubBillingMode === "individual" ? "#25476a" : "transparent", color: hubBillingMode === "individual" ? "#fff" : "#25476a", fontSize: 12, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>One learner</button></div></div>
        {hubBillingMode === "group" && <><form onSubmit={previewBulkInvoices}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
            <Field label="Scope"><select value={bulkScope} onChange={(e) => { setBulkScope(e.target.value); setBulkPreview(null); }} style={inputStyle}><option value="class">Whole class</option><option value="hub">Whole hub</option></select></Field>
            {bulkScope === "class" && <Field label="Class"><select value={bulkClassId} onChange={(e) => { setBulkClassId(e.target.value); setBulkPreview(null); }} style={inputStyle}><option value="">Select a class</option>{classes.map((cls) => <option key={cls.id} value={cls.id}>{cls.gradeName || cls.name}{cls.streamName ? ` - ${cls.streamName}` : ""}</option>)}</select></Field>}
            <Field label="Invoice type"><select value={bulkType} onChange={(e) => setBulkType(e.target.value)} style={inputStyle}><option value="learner_term">Per learner per term</option><option value="course_module">Per course / module</option><option value="bootcamp">One-time bootcamp</option></select></Field>
            {itemsForBulkType.length > 0 && <Field label="Bill from item (optional)"><select value={bulkItemPick} onChange={(e) => pickBulkItem(e.target.value)} style={inputStyle}><option value="">Type manually</option><ItemOptions items={itemsForBulkType} /></select></Field>}
            <Field label="Amount per learner (KES)"><input type="number" min="0.01" step="0.01" value={bulkAmount} onChange={(e) => setBulkAmount(e.target.value)} placeholder="0.00" style={inputStyle} /></Field>
            <Field label="Description"><input value={bulkDescription} onChange={(e) => setBulkDescription(e.target.value)} placeholder="Term tuition or bootcamp fee" style={inputStyle} /></Field>
            {bulkType === "learner_term" && <Field label="Term / period"><input value={bulkPeriod} onChange={(e) => setBulkPeriod(e.target.value)} placeholder="Term 1, 2026" style={inputStyle} /></Field>}
            <Field label="Due date"><input type="date" value={bulkDueAt} onChange={(e) => setBulkDueAt(e.target.value)} style={inputStyle} /></Field>
          </div>
          <button type="submit" disabled={previewing || !selectedHubId || (bulkScope === "class" && !bulkClassId) || !bulkAmount || !bulkDescription} style={{ ...buttonStyle, marginTop: 14, opacity: previewing ? .6 : 1 }}>{previewing ? "Checking learners…" : "Preview group invoices"}</button>
        </form>
        {bulkPreview && hubBillingMode === "group" && <div style={{ marginTop: 16, padding: 14, background: "#fff", border: "1px solid #D7EAF2", borderRadius: 10 }}><div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><div><strong style={{ fontSize: 13 }}>{bulkPreview.eligible} invoices ready</strong><div style={{ marginTop: 4, fontSize: 12, color: "#6B7280" }}>{bulkPreview.total} learners checked · {bulkPreview.skipped} skipped · Expected total {formatMoney(bulkPreview.eligible * Number(bulkAmount))}</div></div><button type="button" onClick={createBulkInvoices} disabled={creatingBulk || bulkPreview.eligible === 0} style={{ ...buttonStyle, opacity: creatingBulk ? .6 : 1 }}>{creatingBulk ? "Creating…" : "Create and issue"}</button></div>{bulkPreview.learners?.filter((row) => row.status === "skipped").slice(0, 5).map((row) => <div key={row.learnerId} style={{ marginTop: 8, fontSize: 11.5, color: "#B45309" }}>{row.name}: {row.reason}</div>)}{bulkPreview.skipped > 5 && <div style={{ marginTop: 6, fontSize: 11.5, color: "#9CA3AF" }}>And {bulkPreview.skipped - 5} more skipped learners.</div>}</div>}
        </>}
      </section>}

      {!isLearner && showForm && (isAdmin || hubBillingMode === "individual") && (
        <form onSubmit={submit} style={{ background: isAdmin ? "#fff" : "transparent", border: isAdmin ? "1px solid #E5E7EB" : 0, borderRadius: isAdmin ? 14 : 0, padding: isAdmin ? 20 : 0, marginBottom: isAdmin ? 18 : 0 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 16 }}><div><h2 style={{ margin: 0, fontSize: 16 }}>Create invoice</h2><p style={{ margin: "4px 0 0", fontSize: 12, color: "#6B7280" }}>{isAdmin ? "Invoice a learning hub for platform services." : "Invoice a learner; their parent account will receive the notification."}</p></div><DescriptionOutlinedIcon sx={{ color: "#38aae1" }} /></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, marginBottom: 16 }}>
            {(isAdmin ? ["hub_subscription"] : ["learner_term", "course_module", "bootcamp"]).map((type) => <button key={type} type="button" onClick={() => { setInvoiceType(type); setLearnerId(""); }} style={{ textAlign: "left", padding: "12px 13px", borderRadius: 10, border: `1.5px solid ${invoiceType === type ? "#38aae1" : "#E5E7EB"}`, background: invoiceType === type ? "#F1F9FD" : "#fff", cursor: "pointer", fontFamily: "inherit" }}><div style={{ fontSize: 12.5, fontWeight: 800, color: "#25476a" }}>{TYPE_LABELS[type]}</div><div style={{ marginTop: 4, fontSize: 11, lineHeight: 1.4, color: "#6B7280" }}>{TYPE_HELP[type]}</div></button>)}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
            {isAdmin && <Field label="Learning hub"><select value={hubId} onChange={(e) => { setHubId(e.target.value); setAdminClassId(""); setLearnerId(""); }} style={inputStyle}><option value="">Select a hub</option>{hubs.map((hub) => <option key={hub.id} value={hub.id}>{hub.name}</option>)}</select></Field>}
            {isAdmin && <Field label="Charge scope"><select value={adminScope} onChange={(e) => { setAdminScope(e.target.value); setAdminClassId(""); }} style={inputStyle}><option value="hub">Whole hub</option><option value="class">Specific class</option></select></Field>}
            {isAdmin && adminScope === "class" && <Field label="Class"><select value={adminClassId} onChange={(e) => setAdminClassId(e.target.value)} style={inputStyle}><option value="">Select a class</option>{classes.map((cls) => <option key={cls.id} value={cls.id}>{cls.gradeName || cls.name}{cls.streamName ? ` - ${cls.streamName}` : ""}</option>)}</select></Field>}
            <Field label="Invoice type"><select value={invoiceType} onChange={(e) => { setInvoiceType(e.target.value); setLearnerId(""); }} style={inputStyle}>{(isAdmin ? ["hub_subscription"] : ["learner_term", "course_module", "bootcamp"]).map((type) => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}</select></Field>
            {invoiceType !== "hub_subscription" && <Field label="Learner"><select value={learnerId} onChange={(e) => setLearnerId(e.target.value)} style={inputStyle}><option value="">Select a learner</option>{learners.map((learner) => <option key={learner.id} value={learner.id}>{learner.firstName} {learner.lastName}</option>)}</select></Field>}
            {invoiceType === "course_module" && <Field label="Course / module"><select value={courseId} onChange={(e) => setCourseId(e.target.value)} style={inputStyle}><option value="">Optional course link</option>{courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}</select></Field>}
            {itemsForType.length > 0 && <Field label="Bill from item (optional)"><select value={itemPick} onChange={(e) => pickItem(e.target.value)} style={inputStyle}><option value="">Type manually</option><ItemOptions items={itemsForType} /></select></Field>}
            <Field label="Description"><input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={invoiceType === "bootcamp" ? "Robotics bootcamp" : "Tuition / course fee"} style={inputStyle} /></Field>
            <Field label={isAdmin ? "Amount per learner (KES)" : "Amount (KES)"}><input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" style={inputStyle} /></Field>
            {invoiceType === "learner_term" && <Field label="Term / period"><input value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} placeholder="Term 1, 2026" style={inputStyle} /></Field>}
            <Field label="Due date"><input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} style={inputStyle} /></Field>
          </div>
          <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} style={{ ...inputStyle, marginTop: 12, resize: "vertical" }} /></Field>
          {isAdmin && <div style={{ marginTop: 12 }}><LinkPicker types={linkTypes} value={invoiceLink} onChange={setInvoiceLink} idPrefix="new-invoice" context="invoice" /></div>}
          <div style={{ marginTop: 14, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><span style={{ fontSize: 11.5, color: "#6B7280" }}><SchoolIcon sx={{ fontSize: 15, verticalAlign: "middle", marginRight: 4 }} />{isAdmin ? `${adminLearnerCount} active learner${adminLearnerCount === 1 ? "" : "s"} · ${adminScope === "hub" ? activeClasses.length : 1} active class${(adminScope === "hub" ? activeClasses.length : 1) === 1 ? "" : "es"} · Total ${formatMoney(adminLearnerCount * Number(amount || 0))}` : "Invoices are saved as drafts before sending."}</span><button type="submit" disabled={creating || !selectedHubId || !description || !amount || (isAdmin && adminLearnerCount === 0) || (isAdmin && adminScope === "class" && !adminClassId) || (invoiceType !== "hub_subscription" && !learnerId)} style={{ ...buttonStyle, opacity: creating ? .6 : 1 }}>{creating ? "Saving…" : "Save draft"}</button></div>
        </form>
      )}

      <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 14, overflow: "hidden" }}>
        {!isLearner && invoices.length > 0 && (
          // One tab per place invoices come from, each with how many and what's still owed.
          <div role="tablist" aria-label="Where invoices came from" style={{ display: "flex", gap: 6, padding: "12px 16px", borderBottom: "1px solid #EEF1F5", overflowX: "auto" }}>
            {[{ key: "all", label: "All" }, ...SOURCES].filter((s) => s.key === "all" || s.key === sourceFilter || sourceCounts[s.key]?.count).map((s) => {
              const active = sourceFilter === s.key;
              const c = sourceCounts[s.key] || { count: 0, due: 0 };
              return (
                <button key={s.key} type="button" role="tab" aria-selected={active} onClick={() => setSourceFilter(s.key)} style={{ flexShrink: 0, textAlign: "left", padding: "8px 12px", borderRadius: 10, cursor: "pointer", fontFamily: "inherit", border: `1.5px solid ${active ? "#25476a" : "#E5E7EB"}`, background: active ? "#25476a" : "#fff", color: active ? "#fff" : "#374151" }}>
                  <span style={{ display: "block", fontSize: 12.5, fontWeight: 800 }}>{s.label} <span style={{ opacity: 0.7 }}>({c.count})</span></span>
                  <span style={{ display: "block", fontSize: 11, marginTop: 1, color: active ? "rgba(255,255,255,.8)" : c.due > 0 ? "#C2410C" : "#6B7280" }}>{c.due > 0 ? `${formatMoney(c.due)} due` : "Nothing due"}</span>
                </button>
              );
            })}
          </div>
        )}
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #EEF1F5", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><div><h2 style={{ margin: 0, fontSize: 16 }}>Invoices</h2><p style={{ margin: "4px 0 0", fontSize: 12, color: "#6B7280" }}>{filteredInvoices.length} of {invoices.length} invoice{invoices.length === 1 ? "" : "s"}</p></div><div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><label style={{ position: "relative" }}><SearchIcon sx={{ position: "absolute", left: 9, top: 8, fontSize: 16, color: "#9CA3AF" }} /><input aria-label="Search invoices" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search invoice number or name" style={{ ...inputStyle, width: 210, paddingLeft: 30 }} /></label>{!isLearner && invoiceSchools.length > 1 && <select aria-label="Filter by school" value={schoolFilter} onChange={(e) => setSchoolFilter(e.target.value)} style={{ ...inputStyle, width: 170, borderColor: schoolFilter !== "all" ? "#25476a" : undefined }}><option value="all">All schools</option>{invoiceSchools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}<select aria-label="Filter invoice status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...inputStyle, width: 145 }}><option value="all">All statuses</option>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div></div>
        {invoicesLoading ? <LoadingState label="Loading invoices…" /> : filteredInvoices.length === 0 ? (
          <EmptyState
            icon={ReceiptLongIcon}
            title={invoices.length === 0 ? "No invoices yet" : "No matching invoices"}
            subtitle={invoices.length === 0 && !isLearner ? "Create a draft above to start your billing record." : "Try a different search or status filter."}
          />
        ) : pagedInvoices.map((invoice) => (
          <div key={invoice.id} role="button" tabIndex={0} {...rowHoverHandlers} onClick={() => navigate(`${isLearner ? `${familyBillingBase(user)}/invoices` : user?.role === "school" ? "/school-portal/billing" : "/billing"}/${invoice.id}`)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); navigate(`${isLearner ? `${familyBillingBase(user)}/invoices` : user?.role === "school" ? "/school-portal/billing" : "/billing"}/${invoice.id}`); } }} style={{ padding: "16px 20px", borderBottom: "1px solid #F3F4F6", display: "grid", gridTemplateColumns: "minmax(220px, 1fr) auto", alignItems: "center", gap: 16, cursor: "pointer", transition: "background .12s" }}>
            <div style={{ minWidth: 0 }}><div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}><strong style={{ fontSize: 13, color: "#111827" }}>{invoice.invoiceNumber}</strong><StatusPill status={invoice.status} />{!isLearner && <KindPill kind={invoice.customerKind} />}</div>{invoice.billTo?.name && <div style={{ fontSize: 12.5, color: "#374151", fontWeight: 600, marginTop: 3 }}>{invoice.billTo.name}</div>}{!isLearner && <InvoiceSourceLine invoice={invoice} role={user?.role} />}<div style={{ fontSize: 12, color: "#6B7280", marginTop: 3 }}>{TYPE_LABELS[invoice.invoiceType]} <span style={{ color: "#CBD5E1" }}>·</span> Created {formatDate(invoice.createdAt)} <span style={{ color: "#CBD5E1" }}>·</span> Due {formatDate(invoice.dueAt, "No due date")}</div></div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 14, flexWrap: "wrap" }}><div style={{ textAlign: "right" }}><div style={{ fontSize: 14, fontWeight: 850, color: "#25476a" }}>{formatMoney(invoice.total, invoice.currency)}</div><div style={{ fontSize: 11, color: invoice.amountDue > 0 ? "#C2410C" : "#047857", marginTop: 3 }}>{invoice.amountDue > 0 ? `${formatMoney(invoice.amountDue, invoice.currency)} due` : "Fully paid"}</div></div>{!isLearner && <div style={{ display: "flex", gap: 7 }} onClick={(event) => event.stopPropagation()}>{invoice.status === "draft" && <button type="button" title="Issue invoice" aria-label={`Issue ${invoice.invoiceNumber}`} onClick={() => issueInvoice(invoice.id)} style={{ ...buttonStyle, display: "inline-flex", alignItems: "center", gap: 5 }}><SendIcon sx={{ fontSize: 15 }} />Issue</button>}{["draft", "issued", "overdue"].includes(invoice.status) && <button type="button" title="Cancel invoice" aria-label={`Cancel ${invoice.invoiceNumber}`} onClick={() => cancelInvoice(invoice.id)} style={{ ...buttonStyle, padding: "8px 10px", background: "#fff", color: "#B91C1C", border: "1px solid #FECACA" }}><CancelOutlinedIcon sx={{ fontSize: 17 }} /></button>}</div>}</div>
          </div>
        ))}
        <Pagination page={invoicePage} pageCount={invoicePageCount} onChange={setInvoicePage} />
      </div>

      {!isLearner && recentReceipts.length > 0 && (
        <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 14, overflow: "hidden", marginTop: 16 }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid #EEF1F5", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Recent receipts</h2>
            <Link to={receiptsBasePath} style={{ fontSize: 12, fontWeight: 700, color: "#25476a", textDecoration: "none" }}>View all receipts →</Link>
          </div>
          {recentReceipts.map((receipt) => (
            <div
              key={receipt.id}
              role="button"
              tabIndex={0}
              {...rowHoverHandlers}
              onClick={() => navigate(`${receiptsBasePath}/${receipt.invoiceId}/${receipt.id}`)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); navigate(`${receiptsBasePath}/${receipt.invoiceId}/${receipt.id}`); } }}
              style={{ padding: "13px 20px", borderBottom: "1px solid #F3F4F6", display: "grid", gridTemplateColumns: "minmax(180px, 1fr) auto", alignItems: "center", gap: 16, cursor: "pointer", transition: "background .12s" }}
            >
              <div style={{ minWidth: 0 }}>
                <strong style={{ fontSize: 13, color: "#111827" }}>{receipt.receiptNumber}</strong>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 3 }}>{receipt.invoice?.invoiceNumber || "—"} <span style={{ color: "#CBD5E1" }}>·</span> {formatDate(receipt.paidAt)}</div>
              </div>
              <strong style={{ fontSize: 13, fontWeight: 800, color: "#047857" }}>{formatMoney(receipt.amount, receipt.invoice?.currency)}</strong>
            </div>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}
