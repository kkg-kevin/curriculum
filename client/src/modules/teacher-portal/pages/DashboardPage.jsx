import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BRAND } from "../../../theme/brand";
import { readLocal, writeLocal } from "../../../utils/safeStorage";
import Avatar from "../../../components/ui/Avatar";
import AvailabilityPrompt from "../../availability/components/AvailabilityPrompt";
import { announcementsApi } from "../../announcements/services/announcementsApi";
import { useTeacherDashboard } from "../dashboard/useTeacherDashboard";
import {
  AnnouncementCard, ClassesCard, DASHBOARD_CSS, MonthCard, NextUpCard, Skeleton, TodayCard, TodoCard, WeekCard,
  buildTodo, lessonState, longDate, plural, useKenyaClock,
} from "../dashboard/parts";

// The educator's dashboard (redesigned 3 Dec 2026): what's on today and what needs them, across
// every hub they work at, from one summary (GET /api/teacher-portal/dashboard). A hub filter
// narrows it (All hubs by default, remembered in this browser); the portal's own hub switcher is
// hidden here (TeacherPortalLayout) and every row opens its page on that row's hub.
//   Desktop: Today, To do and My classes (tiles) on the left; Next up, the week, the month and the
//   latest announcement on the right, so the two columns come out about even. Phones: Next up, Today, To do, My classes, then the rest.

const HUB_FILTER_KEY = "teacherDashboard.hub";

function greeting(minutes) {
  if (minutes < 12 * 60) return "Good morning";
  if (minutes < 17 * 60) return "Good afternoon";
  return "Good evening";
}

export default function DashboardPage() {
  const { teacher, teacherLoading, email } = useOutletContext();
  const now = useKenyaClock();
  const { data, isLoading, isError, refetch } = useTeacherDashboard({ enabled: !!teacher?.id, fresh: true });
  const { data: news } = useQuery({ queryKey: ["announcements", "mine"], queryFn: announcementsApi.mine, enabled: !!teacher?.id, staleTime: 60 * 1000 });

  const hubs = data?.hubs || [];
  const [savedHub, setSavedHub] = useState(() => readLocal(HUB_FILTER_KEY) || "");
  const hubFilter = hubs.some((h) => h.id === savedHub) ? savedHub : "";
  const chooseHub = (id) => { setSavedHub(id); writeLocal(HUB_FILTER_KEY, id); };
  const inHub = (item) => !hubFilter || !item.hubId || item.hubId === hubFilter;

  const view = useMemo(() => {
    if (!data?.teacher) return null;
    const lessons = (data.lessons || []).filter(inHub);
    const classes = (data.classes || []).filter(inHub);
    const todo = data.todo || {};
    const filtered = {
      ...todo,
      attendance: (todo.attendance || []).filter(inHub),
      marking: { ...(todo.marking || {}), items: (todo.marking?.items || []).filter(inHub) },
      followups: { ...(todo.followups || {}), items: (todo.followups?.items || []).filter(inHub) },
      bookings: { ...(todo.bookings || {}), toMark: (todo.bookings?.toMark || []).filter(inHub) },
      parentCheckins: { ...(todo.parentCheckins || {}), reportsToWrite: (todo.parentCheckins?.reportsToWrite || []).filter(inHub) },
      hubCheckins: (todo.hubCheckins || []).filter(inHub),
      qa: { toReply: (todo.qa?.toReply || []).filter(inHub), upcoming: (todo.qa?.upcoming || []).filter(inHub) },
    };
    return { lessons, classes, todoRows: buildTodo(filtered, now), filtered };
  }, [data, hubFilter, now]); // eslint-disable-line react-hooks/exhaustive-deps

  if (teacherLoading || (teacher && isLoading)) {
    return (
      <div className="td-page">
        <style>{DASHBOARD_CSS}</style>
        <Skeleton height={70} />
        <div className="td-grid">
          <div className="td-col"><Skeleton height={260} /><Skeleton height={300} /></div>
          <div className="td-col"><Skeleton height={170} /><Skeleton height={140} /></div>
        </div>
      </div>
    );
  }
  if (!teacher) {
    return (
      <div className="td-page">
        <style>{DASHBOARD_CSS}</style>
        <div className="td-empty">No educator profile is linked to {email || "this sign-in"} yet. Ask your admin to add you as an educator with this email.</div>
      </div>
    );
  }
  if (isError || !view) {
    return (
      <div className="td-page">
        <style>{DASHBOARD_CSS}</style>
        <div className="td-empty">Your dashboard couldn&apos;t load just now. <button type="button" onClick={() => refetch()} style={{ border: 0, background: "none", color: BRAND.mid, fontWeight: 800, cursor: "pointer" }}>Try again</button></div>
      </div>
    );
  }

  const todayLessons = view.lessons.filter((l) => l.date === now.date && !l.coveredBy);
  const leftToday = todayLessons.filter((l) => lessonState(l, now) !== "done").length;
  const marking = view.filtered.marking.items.reduce((n, g) => n + g.count, 0);
  const registers = view.filtered.attendance.length;
  const summary = [
    todayLessons.length ? (leftToday && leftToday < todayLessons.length ? `${leftToday} of ${plural(todayLessons.length, "lesson")} still to go today` : `${plural(todayLessons.length, "lesson")} today`) : "No lessons today",
    registers ? `${plural(registers, "register")} to take` : null,
    marking ? `${plural(marking, "piece")} to mark` : null,
    view.todoRows.length && !registers && !marking ? `${plural(view.todoRows.length, "thing")} waiting for you` : null,
  ].filter(Boolean).join(" · ");
  const latest = (news?.announcements || []).find((a) => a.state === "live") || null;
  const firstName = data.teacher.firstName || teacher.firstName || "";

  return (
    <div className="td-page">
      <style>{DASHBOARD_CSS}</style>

      <header style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <Avatar firstName={teacher.firstName} lastName={teacher.lastName} photo={teacher.photo} size={48} />
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: BRAND.ink, letterSpacing: "-0.3px" }}>{greeting(now.minutes)}{firstName ? `, ${firstName}` : ""}</h1>
          <p style={{ margin: "2px 0 0", fontSize: 13.5, color: BRAND.muted }}>
            <strong style={{ color: BRAND.inkSoft }}>{longDate(now.date)}</strong> · {summary}
          </p>
        </div>
        {hubs.length > 1 && (
          <div className="td-hubs" role="group" aria-label="Show hub">
            <button type="button" className={`td-hub${!hubFilter ? " is-on" : ""}`} onClick={() => chooseHub("")} aria-pressed={!hubFilter}>All hubs</button>
            {hubs.map((h) => (
              <button key={h.id} type="button" className={`td-hub${hubFilter === h.id ? " is-on" : ""}`} onClick={() => chooseHub(h.id)} aria-pressed={hubFilter === h.id}>{h.name}</button>
            ))}
          </div>
        )}
      </header>

      <AvailabilityPrompt teacherId={teacher.id} />

      <div className="td-grid">
        <div className="td-col">
          <div className="td-o-today"><TodayCard lessons={view.lessons} extras={data.extras || []} now={now} /></div>
          <div className="td-o-todo"><TodoCard rows={view.todoRows} /></div>
          <div className="td-o-classes"><ClassesCard classes={view.classes} /></div>
        </div>
        <div className="td-col">
          <div className="td-o-next"><NextUpCard lessons={view.lessons} extras={data.extras || []} now={now} /></div>
          <div className="td-o-week"><WeekCard week={data.week || []} hubFilter={hubFilter} now={now} /></div>
          <div className="td-o-month"><MonthCard month={data.month} /></div>
          <div className="td-o-news"><AnnouncementCard announcement={latest} /></div>
        </div>
      </div>
    </div>
  );
}
