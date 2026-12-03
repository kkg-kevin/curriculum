import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { techClubApi } from "../services/techClubApi";
import { errorMessage } from "../../home-learning/components/ui";

// Tech Clubs data, shared by the list (/tech-clubs) and a family's page (/tech-clubs/:id): both
// read the same cached memberships list, so opening a family is instant and Back keeps the list.

const asList = (rows) => (Array.isArray(rows) ? rows : []);

export function useMemberships() {
  const query = useQuery({ queryKey: ["tech-clubs", "memberships"], queryFn: () => techClubApi.getAll() });
  return { memberships: asList(query.data), isLoading: query.isLoading, isError: query.isError };
}

// The admin's clubs, each with its classes (the club filter and "Place child").
export function useClubs() {
  const query = useQuery({ queryKey: ["tech-clubs", "clubs"], queryFn: techClubApi.getClubs });
  const clubs = asList(query.data);
  const classesByClub = useMemo(() => new Map(clubs.map((club) => [club.id, club.classes || []])), [clubs]);
  return { clubs, classesByClub };
}

export function usePackages() {
  const query = useQuery({ queryKey: ["tech-clubs", "packages"], queryFn: techClubApi.getPackages });
  const packages = asList(query.data);
  return { packages, isLoading: query.isLoading, hasPublished: packages.some((p) => p.status === "active" && p.isPublished) };
}

function useRefreshing() {
  const queryClient = useQueryClient();
  return (mutationFn, success, failure) => ({
    mutationFn,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["tech-clubs"] });
      toast.success(typeof success === "function" ? success(data) : success);
    },
    onError: (error) => toast.error(errorMessage(error, failure)),
  });
}

// "Invoice what's due now" (every active membership, or one club's).
export function useInvoiceDueNow() {
  const options = useRefreshing();
  return useMutation(options((data) => techClubApi.generateDueInvoices(data), ({ created }) => (created ? `${created} invoice${created === 1 ? "" : "s"} issued` : "Nothing due. Every membership is invoiced up to today"), "Could not raise invoices"));
}

// Everything that can be done to one membership, and which of it is under way.
export function useMembershipActions(id) {
  const options = useRefreshing();
  const updateMutation = useMutation(options(({ id: mid, data }) => techClubApi.updateMembership(mid, data), "Membership updated", "Could not update membership"));
  const placeMutation = useMutation(options(({ id: mid, learnerId, classId }) => techClubApi.placeChild(mid, learnerId, classId), "Child placed", "Could not place child"));
  const removeMutation = useMutation(options(({ id: mid, learnerId }) => techClubApi.removeChild(mid, learnerId), "Removed. They can be added back later", "Could not remove child"));
  const restoreMutation = useMutation(options(({ id: mid, learnerId }) => techClubApi.restoreChild(mid, learnerId), "Child added back", "Could not add child back"));
  const invoiceMutation = useMutation(options(({ id: mid, dueDate }) => techClubApi.generateInvoice(mid, { dueDate }), ({ created, invoice }) => (created ? `Invoice ${invoice.invoiceNumber} issued` : `Already invoiced (${invoice.invoiceNumber})`), "Could not raise invoice"));
  const approveMutation = useMutation(options(({ id: mid, data }) => techClubApi.approveSignup(mid, data), "Payment approved. The family can now log in", "Could not approve the payment"));
  const declineMutation = useMutation(options((mid) => techClubApi.declineSignup(mid), "Sign-up declined", "Could not decline the sign-up"));

  // `done` runs only when the request succeeds (e.g. to close a form).
  const actions = {
    updateMembership: (mid, data, done) => updateMutation.mutate({ id: mid, data }, { onSuccess: done }),
    placeChild: (mid, learnerId, classId, done) => placeMutation.mutate({ id: mid, learnerId, classId }, { onSuccess: done }),
    removeChild: (mid, learnerId) => removeMutation.mutate({ id: mid, learnerId }),
    restoreChild: (mid, learnerId) => restoreMutation.mutate({ id: mid, learnerId }),
    invoice: (data) => invoiceMutation.mutate(data),
    approveSignup: (mid, data, done) => approveMutation.mutate({ id: mid, data }, { onSuccess: done }),
    declineSignup: (mid, done) => declineMutation.mutate(mid, { onSuccess: done }),
  };
  const pending = {
    updating: updateMutation.isPending && updateMutation.variables?.id === id,
    child: (placeMutation.isPending && placeMutation.variables?.id === id) || (restoreMutation.isPending && restoreMutation.variables?.id === id),
    invoicing: invoiceMutation.isPending && invoiceMutation.variables?.id === id,
    approving: approveMutation.isPending && approveMutation.variables?.id === id,
    declining: declineMutation.isPending && declineMutation.variables === id,
  };
  return { actions, pending };
}
