import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { adminsApi } from "../services/adminsApi";

const errorText = (err, fallback) => err.response?.data?.message || err.message || fallback;

export function useAdminsQuery() {
  return useQuery({ queryKey: ["admins", "list"], queryFn: adminsApi.list });
}

export function useAdminCandidates(enabled) {
  return useQuery({ queryKey: ["admins", "candidates"], queryFn: adminsApi.candidates, enabled, staleTime: 30 * 1000 });
}

export function useCreateAdmin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminsApi.createAdmin,
    onSuccess: (admin) => { toast.success(`${admin.email} is now an admin`); queryClient.invalidateQueries({ queryKey: ["admins"] }); },
    // The panel shows the server's message beside the form (e.g. "That email already signs in…").
  });
}

export function usePromoteAdmin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminsApi.promote,
    onSuccess: (person) => { toast.success(`${person.name || person.email} is now an admin`); queryClient.invalidateQueries({ queryKey: ["admins"] }); },
    onError: (err) => toast.error(errorText(err, "They couldn't be made an admin")),
  });
}

export function useRemoveAdmin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminsApi.remove,
    onSuccess: (r) => {
      toast.success(r.switchedOff ? `${r.name || r.email} is no longer an admin; their login is switched off` : `${r.name || r.email} is no longer an admin (back to ${r.becomes.join(", ").toLowerCase()})`);
      queryClient.invalidateQueries({ queryKey: ["admins"] });
    },
    onError: (err) => toast.error(errorText(err, "Their admin rights couldn't be removed")),
  });
}

export function useReassignOwner() {
  return useMutation({
    mutationFn: adminsApi.reassignOwner,
    onSuccess: (result) => toast.success(`Moved to ${result.movedTo.email}`),
    onError: (err) => toast.error(errorText(err, "Failed to reassign")),
  });
}
