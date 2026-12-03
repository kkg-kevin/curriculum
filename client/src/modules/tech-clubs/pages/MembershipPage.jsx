import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { FiArrowLeft } from "react-icons/fi";
import { useAuth } from "../../../context/AuthContext";
import { can } from "../../../hooks/usePermissions";
import MembershipCard from "../components/MembershipCard";
import LinkedExpenses from "../../expenses/components/LinkedExpenses";
import ProfitCard from "../../profit-loss/components/ProfitCard";
import { panelStyle } from "../../home-learning/components/ui";
import { useClubs, useMembershipActions, useMemberships, usePackages } from "../hooks/useTechClubs";

// One family's club membership (/tech-clubs/:id), opened from the Tech Clubs list: approve the
// sign-up, place children, invoices, edit details. Home Learning's HouseholdPage, for clubs.
export default function MembershipPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { memberships, isLoading, isError } = useMemberships();
  const { classesByClub } = useClubs();
  const { packages } = usePackages();
  const { actions, pending } = useMembershipActions(id);
  const membership = memberships.find((m) => m.id === id);

  // Back to the list as it was left (club, search, filters, sort), when we came from it.
  const backTo = `/tech-clubs${location.state?.from || ""}`;
  // A declined sign-up is gone, so its page goes back to the list.
  const pageActions = { ...actions, declineSignup: (mid) => actions.declineSignup(mid, () => navigate(backTo)) };

  return <div style={{ width: "100%", fontFamily: "Inter, sans-serif", color: "#111827", display: "grid", gridTemplateColumns: "100%", gap: 14 }}>
    <Link to={backTo} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, color: "#25476a", textDecoration: "none", justifySelf: "start" }}><FiArrowLeft size={14} /> Tech Clubs</Link>
    {isLoading
      ? <div style={{ ...panelStyle, color: "#6B7280" }}>Loading the membership…</div>
      : isError || !membership
        ? <div style={{ ...panelStyle, color: "#6B7280" }}>This membership couldn&apos;t be found. It may have been declined or removed. <Link to="/tech-clubs" style={{ color: "#25476a", fontWeight: 700 }}>Back to all members</Link></div>
        : <MembershipCard
          key={membership.id}
          membership={membership}
          classes={classesByClub.get(membership.hubId) || []}
          packages={packages}
          canBill={can(user, "billing", "create")}
          canApprove={can(user, "billing", "edit")}
          canDecline={can(user, "tech-clubs", "delete")}
          actions={pageActions}
          pending={pending}
        />}
    {membership && <ProfitCard type="club" id={membership.id} />}
    {membership && <LinkedExpenses type="club" id={membership.id} title="Expenses for this family" />}
  </div>;
}
