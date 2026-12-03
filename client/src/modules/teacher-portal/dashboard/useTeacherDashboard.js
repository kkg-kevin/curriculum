import { useQuery } from "@tanstack/react-query";
import api from "../../../services/api";

// The educator dashboard's summary (server modules/teacher-dashboard/, 3 Dec 2026): today's
// lessons, what needs them, their classes and their month, across every hub. The sidebar's
// counts read the same query, so a page and the menu never disagree and it loads once.
export const TEACHER_DASHBOARD_KEY = ["teacher-dashboard"];

// The dashboard page asks afresh each time it opens (`fresh`), showing what it had meanwhile.
export function useTeacherDashboard({ enabled = true, fresh = false } = {}) {
  return useQuery({
    queryKey: TEACHER_DASHBOARD_KEY,
    queryFn: () => api.get("/api/teacher-portal/dashboard").then((r) => r.data.data),
    enabled,
    staleTime: 60 * 1000,
    ...(fresh ? { refetchOnMount: "always" } : {}),
    refetchInterval: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  });
}
