import { useMemo, useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { FiAlertCircle, FiCheckCircle, FiChevronRight, FiCpu, FiSearch, FiX } from "react-icons/fi";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import { HOUSEHOLD_STATUS, Initials, Pill, formatMoney, inputStyle, panelStyle, secondaryButton, statusFilterOptions } from "../../home-learning/components/ui";
import { Segmented } from "../../../components/ui/TabBar";
import { pricePer } from "../../../utils/billingPeriods";
import { FLAGS, FLAG_TONES, membershipFlags } from "../components/membershipFlags";
import { useClubs, useInvoiceDueNow, useMemberships, usePackages } from "../hooks/useTechClubs";

/*
 * Tech Clubs (3 Dec 2026): one short row per family's membership. Click one to open it
 * (MembershipPage, /tech-clubs/:id), where children are placed, the sign-up approved and invoices
 * seen. Above the list, "Needs attention" counts what's waiting and filters to it. Club, search,
 * status, attention and sort live in the address, so Back from a family returns to the list as
 * it was left. Laid out like Home Learning's list.
 */
const STATUS_FILTERS = ["all", "active", "pending", "paused", "cancelled"];
const SORTS = [
  ["name", "Name A–Z"],
  ["attention", "Needs attention first"],
  ["newest", "Newest first"],
  ["owed", "Most owed"],
  ["club", "Club"],
];
const PAGE = 50;

const searchText = (m) => [
  m.guardianName, m.guardianPhone, m.guardianEmail, m.club?.name, m.package?.name,
  ...(m.children || []).map((c) => (c.learner ? `${c.learner.firstName} ${c.learner.lastName} ${c.learner.username || ""}` : "")),
].filter(Boolean).join(" ").toLowerCase();

const flagTotal = (flags) => Object.values(flags).reduce((sum, n) => sum + n, 0);

// Desktop: a table-like grid. Phones: each row stacks into a small card (no sideways scroll).
const STYLES = `
  .tc-list { background: #fff; border: 1px solid #E5E7EB; border-radius: 16px; box-shadow: 0 2px 8px rgba(15,23,42,.04); overflow: hidden; }
  .tc-grid { display: grid; grid-template-columns: minmax(0,2.2fr) minmax(0,1.3fr) minmax(0,1.6fr) minmax(0,1.4fr) minmax(0,1fr) 96px 16px; grid-template-areas: "fam club kids pkg bal status chev"; gap: 16px; align-items: center; padding: 13px 18px; }
  .tc-head { font-size: 11px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: #6B7280; background: #F8FAFC; border-bottom: 1px solid #EEF1F5; padding-top: 10px; padding-bottom: 10px; }
  .tc-row { text-decoration: none; color: inherit; border-top: 1px solid #EEF1F5; transition: background .12s; }
  .tc-head + .tc-row { border-top: 0; }
  .tc-row:hover { background: #F8FAFC; }
  .tc-row:focus-visible { outline: 2px solid #2E7DB5; outline-offset: -2px; }
  .tc-fam { grid-area: fam; } .tc-club { grid-area: club; } .tc-kids { grid-area: kids; } .tc-pkg { grid-area: pkg; } .tc-bal { grid-area: bal; } .tc-status { grid-area: status; } .tc-chev { grid-area: chev; color: #9CA3AF; }
  .tc-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tc-page .ui-tab-scroll { flex-wrap: wrap; }
  .tc-chip { border: 1px solid transparent; cursor: pointer; font-family: inherit; }
  .tc-chip:hover { filter: brightness(.97); }
  .tc-chip:focus-visible { outline: 2px solid #2E7DB5; outline-offset: 2px; }
  @media (max-width: 760px) {
    .tc-head { display: none; }
    .tc-grid { grid-template-columns: minmax(0,1fr) auto; grid-template-areas: "fam status" "club club" "kids kids" "pkg bal"; gap: 8px 12px; padding: 14px 16px; }
    .tc-chev { display: none; }
    .tc-bal { text-align: right; }
    .tc-club, .tc-kids, .tc-pkg { padding-left: 50px; }
  }
`;

function FlagChips({ flags }) {
  const shown = FLAGS.filter((flag) => flags[flag.key] > 0);
  if (!shown.length) return null;
  return <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 6 }}>
    {shown.map((flag) => <Pill key={flag.key} tone={FLAG_TONES[flag.key]}>{flag.count && flags[flag.key] > 1 ? `${flags[flag.key]} ` : ""}{flag.short.toLowerCase().replace(/^./, (c) => c.toUpperCase())}</Pill>)}
  </div>;
}

function MembershipRow({ membership, flags, from }) {
  const status = HOUSEHOLD_STATUS[membership.status] || HOUSEHOLD_STATUS.pending;
  const children = (membership.children || []).filter((c) => c.status !== "removed");
  const activeCount = children.filter((c) => c.status === "active").length;
  const outstanding = Number(membership.billing?.outstanding) || 0;
  const overdue = !!membership.billing?.overdue;
  const per = pricePer(0, membership.billingPeriod).split("/")[1];
  return <Link to={`/tech-clubs/${membership.id}`} state={{ from }} className="tc-grid tc-row" aria-label={`Open ${membership.guardianName}'s membership`}>
    <div className="tc-fam" style={{ display: "flex", gap: 12, alignItems: "flex-start", minWidth: 0 }}>
      <Initials name={membership.guardianName} size={38} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="tc-ellipsis" style={{ fontWeight: 700, fontSize: 14, color: "#111827" }}>{membership.guardianName}</div>
        <div className="tc-ellipsis" style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>{membership.guardianPhone || membership.guardianEmail || "No contact details"}{membership.source === "website" ? " · Website" : ""}</div>
        <FlagChips flags={flags} />
      </div>
    </div>
    <div className="tc-club tc-ellipsis" style={{ fontSize: 13, fontWeight: 600, color: "#25476a" }}>{membership.club?.name || "No club"}</div>
    <div className="tc-kids" style={{ minWidth: 0 }}>
      <div className="tc-ellipsis" style={{ fontSize: 13, color: children.length ? "#374151" : "#9CA3AF" }}>{children.length ? children.map((c) => c.learner?.firstName || "Learner").join(", ") : "No children yet"}</div>
      <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>{activeCount} of {membership.childCount} places</div>
    </div>
    <div className="tc-pkg" style={{ minWidth: 0 }}>
      <div className="tc-ellipsis" style={{ fontSize: 13, color: "#374151" }}>{membership.package?.name || "No package"}</div>
      <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>{formatMoney(membership.amount)}{per ? ` / ${per}` : ""}</div>
    </div>
    <div className="tc-bal">
      {outstanding > 0
        ? <><div style={{ fontSize: 13, fontWeight: 800, color: overdue ? "#B91C1C" : "#B45309" }}>{formatMoney(outstanding)}</div><div style={{ fontSize: 11, color: overdue ? "#B91C1C" : "#6B7280", marginTop: 2 }}>{overdue ? "Overdue" : "Owed"}</div></>
        : <div style={{ fontSize: 12, color: "#047857", fontWeight: 600 }}>Paid up</div>}
    </div>
    <div className="tc-status"><Pill tone={status}>{status.label}</Pill></div>
    <FiChevronRight className="tc-chev" aria-hidden size={16} />
  </Link>;
}

export default function TechClubsPage() {
  const { user } = useAuth();
  const location = useLocation();
  // Raising invoices needs Billing → Add.
  const canBill = can(user, "billing", "create");
  const [searchParams, setSearchParams] = useSearchParams();
  const [limit, setLimit] = useState(PAGE);
  const { memberships, isLoading } = useMemberships();
  const { clubs } = useClubs();
  const { isLoading: packagesLoading, hasPublished } = usePackages();
  const invoiceDue = useInvoiceDueNow();

  const search = searchParams.get("q") || "";
  const clubFilter = searchParams.get("club") || "all";
  const statusFilter = STATUS_FILTERS.includes(searchParams.get("status")) ? searchParams.get("status") : "all";
  const flagFilter = FLAGS.some((f) => f.key === searchParams.get("flag")) ? searchParams.get("flag") : null;
  const sort = SORTS.some(([key]) => key === searchParams.get("sort")) ? searchParams.get("sort") : "name";
  const setParam = (key, value, fallback) => {
    setLimit(PAGE);
    setSearchParams((params) => {
      const out = new URLSearchParams(params);
      if (!value || value === fallback) out.delete(key); else out.set(key, value);
      return out;
    }, { replace: true });
  };

  // The counts above the list follow the chosen club.
  const inClub = useMemo(() => memberships.filter((m) => clubFilter === "all" || m.hubId === clubFilter), [memberships, clubFilter]);
  const flagsById = useMemo(() => new Map(memberships.map((m) => [m.id, membershipFlags(m)])), [memberships]);
  const flagCounts = useMemo(() => Object.fromEntries(FLAGS.map((f) => [f.key, inClub.filter((m) => flagsById.get(m.id)[f.key] > 0).length])), [inClub, flagsById]);
  const statusCounts = useMemo(() => inClub.reduce((counts, m) => ({ ...counts, [m.status]: (counts[m.status] || 0) + 1 }), { all: inClub.length }), [inClub]);
  const childrenInClubs = useMemo(() => memberships.reduce((n, m) => n + (m.status === "cancelled" ? 0 : (m.children || []).filter((c) => c.status === "active").length), 0), [memberships]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = inClub.filter((m) => (statusFilter === "all" || m.status === statusFilter)
      && (!flagFilter || flagsById.get(m.id)[flagFilter] > 0)
      && (!query || searchText(m).includes(query)));
    const byName = (a, b) => (a.guardianName || "").localeCompare(b.guardianName || "");
    const compare = {
      name: byName,
      newest: (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
      owed: (a, b) => (Number(b.billing?.outstanding) || 0) - (Number(a.billing?.outstanding) || 0) || byName(a, b),
      attention: (a, b) => flagTotal(flagsById.get(b.id)) - flagTotal(flagsById.get(a.id)) || byName(a, b),
      club: (a, b) => (a.club?.name || "").localeCompare(b.club?.name || "") || byName(a, b),
    }[sort];
    return [...rows].sort(compare);
  }, [inClub, search, statusFilter, flagFilter, sort, flagsById]);

  // Old links (Billing invoices, Enquiries, expenses, notifications) used ?membership=<id>.
  const legacyId = searchParams.get("membership");
  if (legacyId) return <Navigate replace to={`/tech-clubs/${legacyId}`} />;

  const anyAttention = FLAGS.some((f) => flagCounts[f.key] > 0);
  const filtered = search || statusFilter !== "all" || flagFilter || clubFilter !== "all";

  return <div className="tc-page" style={{ width: "100%", fontFamily: "Inter, sans-serif", color: "#111827", display: "grid", gridTemplateColumns: "100%", gap: 16 }}>
    <style>{STYLES}</style>
    <header style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
      <div style={{ width: 48, height: 48, borderRadius: 14, background: "#E8F5FB", color: "#25476a", display: "grid", placeItems: "center", flexShrink: 0 }}><FiCpu size={23} /></div>
      <div style={{ flex: "1 1 260px", minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: 25, fontWeight: 800 }}>Tech Clubs</h1>
        <p style={{ margin: "4px 0 0", color: "#6B7280", fontSize: 14 }}>
          {memberships.length} {memberships.length === 1 ? "family" : "families"} · {childrenInClubs} {childrenInClubs === 1 ? "child" : "children"} in clubs. Open a family to approve their sign-up, place children in a class, see invoices and edit details. Invoices go out automatically each billing period. Packages are set up in <Link to="/billing?tab=packages" style={{ color: "#25476a", fontWeight: 700 }}>Billing → Packages</Link>.
        </p>
      </div>
      {canBill && <button type="button" title="Invoices are raised automatically every hour. This does it now" disabled={invoiceDue.isPending} onClick={() => invoiceDue.mutate(clubFilter !== "all" ? { hubId: clubFilter } : {})} style={{ ...secondaryButton, padding: "10px 14px", fontSize: 13 }}>{invoiceDue.isPending ? "Invoicing…" : clubFilter === "all" ? "Invoice what's due now" : "Invoice this club's due now"}</button>}
    </header>

    {!packagesLoading && !hasPublished && <div role="status" style={{ ...panelStyle, padding: "14px 18px", background: "#FFF7E8", borderColor: "#FDE3B0", color: "#92400E", fontSize: 13 }}>
      No club package is on the website yet, so families can&apos;t sign up. Create one in{" "}
      <Link to="/billing?tab=packages" style={{ color: "#92400E", fontWeight: 800 }}>Billing → Packages</Link> and tick &quot;Show on the website&quot;.
    </div>}

    {!isLoading && memberships.length > 0 && <section aria-label="Needs attention" style={{ ...panelStyle, padding: "14px 18px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      {anyAttention
        ? <>
          <strong style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13, color: "#92400E" }}><FiAlertCircle /> Needs attention</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {FLAGS.filter((f) => flagCounts[f.key] > 0).map((flag) => {
              const on = flagFilter === flag.key;
              const tone = FLAG_TONES[flag.key];
              return <button key={flag.key} type="button" className="tc-chip" aria-pressed={on} onClick={() => setParam("flag", on ? null : flag.key)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 11px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, color: on ? "#fff" : tone.color, background: on ? tone.color : tone.background, borderColor: on ? tone.color : "transparent" }}>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{flagCounts[flag.key]}</span> {(flagCounts[flag.key] === 1 && flag.one ? flag.one : flag.label).toLowerCase()}{on && <FiX aria-label="clear" />}
              </button>;
            })}
          </div>
        </>
        : <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13, color: "#047857", fontWeight: 700 }}><FiCheckCircle /> All caught up. No sign-ups, placements or overdue bills waiting.</span>}
    </section>}

    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 340 }}>
        <FiSearch style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "#9CA3AF" }} />
        <input type="search" aria-label="Search members" placeholder="Search parent, phone or child…" value={search} onChange={(e) => setParam("q", e.target.value)} style={{ ...inputStyle, paddingLeft: 32, fontSize: 13 }} />
      </div>
      <select aria-label="Club" value={clubFilter} onChange={(e) => setParam("club", e.target.value, "all")} style={{ ...inputStyle, width: "auto", maxWidth: 240, padding: "8px 10px", fontSize: 13 }}>
        <option value="all">All clubs</option>
        {clubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
      </select>
      <Segmented label="Status" options={statusFilterOptions(STATUS_FILTERS, statusCounts)} value={statusFilter} onChange={(value) => setParam("status", value, "all")} />
      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "#6B7280", fontWeight: 600, marginLeft: "auto" }}>
        Sort
        <select value={sort} onChange={(e) => setParam("sort", e.target.value, "name")} style={{ ...inputStyle, width: "auto", padding: "7px 10px", fontSize: 13 }}>
          {SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
    </div>

    {isLoading
      ? <div style={{ ...panelStyle, color: "#6B7280" }}>Loading members…</div>
      : memberships.length === 0
        ? <div style={{ ...panelStyle, textAlign: "center", color: "#6B7280", padding: 36 }}>No families have joined a club yet. When a parent signs up on the website&apos;s club page, they appear here for you to approve.</div>
        : visible.length === 0
          ? <div style={{ ...panelStyle, textAlign: "center", color: "#6B7280", padding: 36 }}>No members match.{filtered && <div style={{ marginTop: 12 }}><button type="button" onClick={() => { setLimit(PAGE); setSearchParams(sort === "name" ? {} : { sort }, { replace: true }); }} style={{ ...secondaryButton, fontSize: 13 }}>Clear search and filters</button></div>}</div>
          : <>
            <div style={{ fontSize: 12, color: "#6B7280" }}>{filtered ? `${visible.length} of ${memberships.length} families` : `${memberships.length} families`}</div>
            <nav className="tc-list" aria-label="Members">
              <div className="tc-grid tc-head" aria-hidden><span className="tc-fam">Family</span><span className="tc-club">Club</span><span className="tc-kids">Children</span><span className="tc-pkg">Package</span><span className="tc-bal">Balance</span><span className="tc-status">Status</span><span /></div>
              {visible.slice(0, limit).map((membership) => <MembershipRow key={membership.id} membership={membership} flags={flagsById.get(membership.id)} from={location.search} />)}
            </nav>
            {visible.length > limit && <button type="button" onClick={() => setLimit((n) => n + PAGE)} style={{ ...secondaryButton, justifySelf: "center", padding: "9px 16px", fontSize: 13 }}>Show {Math.min(PAGE, visible.length - limit)} more of {visible.length - limit}</button>}
          </>}
  </div>;
}
