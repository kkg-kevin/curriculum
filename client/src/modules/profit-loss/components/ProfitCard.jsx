import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiArrowRight, FiBarChart2 } from "react-icons/fi";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import { BRAND, card, cardHeading } from "../../../theme/brand";
import { BUDGET_RECORD_TYPES, ksh, kshSigned, marginText, pnlApi } from "../services/pnlApi";
import { Profit } from "./kit";

// A record's profit on its own page (a bootcamp run, a hub, a Home Learning family, a Tech Club
// family, a competition, an event): all time in the earned view, this year, and money actually
// received / paid out. Admins and staff with Profit & loss only; hidden otherwise.
// type: hub | bootcamp | household | club | competition | general_event

export default function ProfitCard({ type, id, style }) {
  const { user } = useAuth();
  const allowed = user && ["admin", "collaborator"].includes(user.role) && can(user, "profit-loss", "view");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["profit-loss", "record", type, id],
    queryFn: () => pnlApi.record(type, id),
    enabled: !!allowed && !!id,
    staleTime: 60 * 1000,
  });
  const budget = useQuery({
    queryKey: ["profit-loss", "budget", type, id],
    queryFn: () => pnlApi.budget(type, id),
    enabled: !!allowed && !!id && BUDGET_RECORD_TYPES.includes(type),
    staleTime: 60 * 1000,
  });
  if (!allowed || isError) return null;
  const b = budget.data?.budget?.comparison;
  const page = data?.programme || budget.data?.record?.programme;
  const e = data?.earned;
  const nothing = data && !e.lines;
  return (
    <section style={{ ...card, padding: 16, ...style }} aria-label="Profit and loss">
      <h3 style={cardHeading}><FiBarChart2 size={13} /> Profit & loss</h3>
      {isLoading ? <p style={{ fontSize: 13, color: BRAND.muted, margin: "10px 0 0" }}>Working it out…</p> : nothing ? (
        <p style={{ fontSize: 13, color: BRAND.muted, margin: "10px 0 0", lineHeight: 1.5 }}>No invoices or costs linked to this yet.</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, marginTop: 12 }}>
            <Fig label="Money in" value={kshSigned(e.moneyIn)} />
            <Fig label="Costs" value={kshSigned(e.costs)} />
            <Fig label={e.profit < 0 ? "Loss" : "Profit"} value={<Profit value={e.profit} strong />} />
          </div>
          <p style={{ fontSize: 12.5, color: BRAND.muted, margin: "10px 0 0", lineHeight: 1.5 }}>
            All time · margin {marginText(e.margin)} · this year {kshSigned(data.thisYear.profit)} · received {kshSigned(data.cash.moneyIn)}, paid out {kshSigned(data.cash.costs)}
          </p>
          {page && (
            <Link to={`/profit-loss/p/${page}/r/${type}/${encodeURIComponent(id)}?period=all`} style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 10, fontSize: 13, fontWeight: 800, color: BRAND.mid, textDecoration: "none" }}>
              Every invoice and cost{BUDGET_RECORD_TYPES.includes(type) ? " · the budget" : ""} <FiArrowRight size={13} />
            </Link>
          )}
        </>
      )}
      {budget.data && (
        <p style={{ fontSize: 12.5, margin: "8px 0 0", lineHeight: 1.5, color: b?.state === "over" ? BRAND.goldText : BRAND.muted, fontWeight: b?.state === "over" ? 800 : 500 }}>
          {b ? `Budget (${budget.data.budget.periodLabel.toLowerCase()}): ${ksh(b.costs.actual)} of ${ksh(b.costs.planned)} spent${b.costs.used !== null ? ` (${b.costs.used}%)` : ""}${b.state === "over" ? " · over budget" : ""}` : "No budget set yet."}
          {!b && page && <> <Link to={`/profit-loss/p/${page}/r/${type}/${encodeURIComponent(id)}?period=all`} style={{ color: BRAND.mid, fontWeight: 800, textDecoration: "none" }}>Set one</Link></>}
        </p>
      )}
    </section>
  );
}

const Fig = ({ label, value }) => (
  <div style={{ minWidth: 0 }}>
    <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".05em", color: BRAND.muted }}>{label}</div>
    <div style={{ fontSize: 15, fontWeight: 900, marginTop: 3, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>{value}</div>
  </div>
);
