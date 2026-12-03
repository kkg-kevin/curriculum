import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiAward, FiBell, FiBookOpen, FiCalendar, FiCheck, FiCheckCircle, FiCheckSquare, FiChevronDown, FiChevronRight,
  FiClock, FiEdit3, FiHome, FiMapPin, FiMessageCircle, FiRepeat, FiStar, FiUserCheck, FiUsers, FiVideo,
} from "react-icons/fi";
import { BRAND, FONT, card, cardHeading, pill } from "../../../theme/brand";

// The educator dashboard's pieces (3 Dec 2026). Everything comes from one summary
// (useTeacherDashboard); these only lay it out. Colours from theme/brand.js: gold = needs you,
// mid blue = on now / good, grey = done. Red is never used here.

// ---------- time on the Kenyan clock ----------

const pad = (n) => String(n).padStart(2, "0");
export function kenyaNow() {
  const k = new Date(Date.now() + 3 * 3600 * 1000);
  return { date: `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`, minutes: k.getUTCHours() * 60 + k.getUTCMinutes() };
}

// The clock, re-read every minute so "on now" and countdowns stay right between refreshes.
export function useKenyaClock() {
  const [now, setNow] = useState(kenyaNow);
  useEffect(() => {
    const timer = setInterval(() => setNow(kenyaNow()), 30 * 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const hhmm = (t) => (t ? String(t).slice(0, 5) : "");
export const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const asDate = (day) => new Date(`${day}T12:00:00Z`);
export const weekday = (day, style = "short") => asDate(day).toLocaleDateString("en-GB", { weekday: style, timeZone: "UTC" });
export const shortDate = (day) => asDate(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const longDate = (day) => asDate(day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export function dayLabel(day, today) {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  if (day === addDays(today, -1)) return "Yesterday";
  return shortDate(day);
}

// Same rule as the server's (teacher-dashboard.rules.js lessonState), on the live clock.
export function lessonState(lesson, now) {
  if (lesson.date < now.date) return "done";
  if (lesson.date > now.date) return "later";
  const start = toMinutes(lesson.startTime);
  const end = lesson.endTime ? toMinutes(lesson.endTime) : start + 60;
  if (now.minutes >= end) return "done";
  if (now.minutes >= start) return "on_now";
  if (start - now.minutes <= 15) return "soon";
  return "later";
}

const duration = (mins) => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
};

// "In 25 min", "On now · ends 10:30", "Tomorrow at 09:00".
export function whenText(lesson, now) {
  const state = lessonState(lesson, now);
  if (state === "on_now") return `On now · ends ${hhmm(lesson.endTime) || "soon"}`;
  if (lesson.date === now.date && state !== "done") return `In ${duration(Math.max(1, toMinutes(lesson.startTime) - now.minutes))}`;
  return `${dayLabel(lesson.date, now.date)} at ${hhmm(lesson.startTime)}`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- links into the other pages ----------

const withHub = (path, hubId, extra = {}) => {
  const params = new URLSearchParams();
  if (hubId) params.set("hub", hubId);
  for (const [k, v] of Object.entries(extra)) if (v) params.set(k, v);
  const q = params.toString();
  return q ? `${path}${path.includes("?") ? "&" : "?"}${q}` : path;
};
export const links = {
  attendance: (l) => withHub("/teacher-portal/attendance", l.hubId, { classId: l.classId, date: l.date }),
  plan: (l) => withHub(`/teacher-portal/course-content/${l.courseId}/sessions/${l.sessionId}/sections/outcomes`, l.hubId),
  cover: (id) => `/teacher-portal/covers/${id}`,
  marking: (g) => withHub(g.issueId ? `/teacher-portal/assessments/${g.issueId}` : "/teacher-portal/assessments", g.hubId),
  cls: (c) => withHub(`/teacher-portal/classes/${c.id}`, c.hubId),
};

// ---------- shared bits ----------

export const box = { ...card, padding: 18, display: "flex", flexDirection: "column", gap: 12, fontFamily: FONT };

export function CardTitle({ icon, children, count, action }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      <h2 style={{ ...cardHeading, color: BRAND.navy, fontSize: 12 }}>{icon}{children}</h2>
      {count != null && count > 0 && <span style={pill("waiting", { padding: "1px 8px", fontSize: 11 })}>{count}</span>}
      <span style={{ flex: 1 }} />
      {action}
    </div>
  );
}

const btnBase = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, fontSize: 12.5, fontWeight: 800, textDecoration: "none", whiteSpace: "nowrap", padding: "8px 12px", fontFamily: FONT, cursor: "pointer", minHeight: 36, boxSizing: "border-box" };
export const BTN = {
  primary: { ...btnBase, background: BRAND.navy, color: "#fff", border: `1px solid ${BRAND.navy}` },
  gold: { ...btnBase, background: BRAND.gold, color: BRAND.navyDeep, border: `1px solid ${BRAND.gold}` },
  live: { ...btnBase, background: BRAND.mid, color: "#fff", border: `1px solid ${BRAND.mid}` },
  quiet: { ...btnBase, background: "#fff", color: BRAND.navy, border: `1px solid ${BRAND.border}` },
};

export function JoinButton({ href, live, label = "Join" }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" style={live ? BTN.live : BTN.quiet}>
      <FiVideo size={14} /> {label}
    </a>
  );
}

const STATE_PILL = {
  on_now: { tone: "good", label: "On now" },
  soon: { tone: "waiting", label: "Starting soon" },
  done: { tone: "neutral", label: "Done" },
  later: null,
};

export function Skeleton({ height = 120 }) {
  return <div className="td-skel" style={{ ...card, height }} />;
}

// ---------- Today ----------

function LessonRow({ lesson, now }) {
  const state = lessonState(lesson, now);
  const p = STATE_PILL[state];
  const live = state === "on_now" || state === "soon";
  const session = [
    lesson.sessionNumber ? `Session ${lesson.sessionNumber}${lesson.sessionCount ? ` of ${lesson.sessionCount}` : ""}` : null,
    lesson.sessionTitle,
  ].filter(Boolean).join(": ");
  let action = null;
  if (lesson.coveredBy) action = <span style={{ fontSize: 12, color: BRAND.muted, fontWeight: 700 }}>Covered by {lesson.coveredBy}</span>;
  else if (lesson.coveringFor) action = <Link to={links.cover(lesson.coveringFor.coverId)} style={state === "later" ? BTN.quiet : BTN.gold}>Open cover page</Link>;
  else if (state !== "later" && lesson.attendanceTaken) action = <span style={{ ...pill("good"), gap: 4 }}><FiCheck size={12} /> Register in</span>;
  else if (state === "on_now" || state === "done") action = <Link to={links.attendance(lesson)} style={BTN.gold}><FiCheckSquare size={14} /> Take attendance</Link>;
  else action = <Link to={links.plan(lesson)} style={BTN.quiet}><FiBookOpen size={14} /> Open plan</Link>;

  return (
    <div className={`td-lesson td-lesson--${state}`}>
      <div className="td-lesson__time">
        <strong>{hhmm(lesson.startTime)}</strong>
        <span>{hhmm(lesson.endTime)}</span>
      </div>
      <div className="td-lesson__body">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14.5, color: BRAND.ink }}>{lesson.className || "Class"}</strong>
          {p && <span style={pill(p.tone, { padding: "1px 8px", fontSize: 10.5 })}>{p.label}</span>}
          {lesson.coveringFor && <span style={pill("info", { padding: "1px 8px", fontSize: 10.5 })}>Covering{lesson.coveringFor.originalTeacherName ? ` for ${lesson.coveringFor.originalTeacherName}` : ""}</span>}
          {lesson.merged && <span style={pill("neutral", { padding: "1px 8px", fontSize: 10.5 })}>Two sessions</span>}
        </div>
        <div style={{ fontSize: 13, color: BRAND.inkSoft, marginTop: 2 }}>{lesson.courseName}{session ? ` · ${session}` : ""}</div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: BRAND.muted, marginTop: 4 }}>
          {lesson.hubName && <span className="td-meta"><FiHome size={12} /> {lesson.hubName}</span>}
          {lesson.room && <span className="td-meta"><FiMapPin size={12} /> {lesson.room}</span>}
          {lesson.online && <span className="td-meta"><FiVideo size={12} /> Online</span>}
        </div>
      </div>
      <div className="td-lesson__actions">
        {lesson.meetingLink && live && !lesson.coveredBy && <JoinButton href={lesson.meetingLink} live />}
        {action}
      </div>
    </div>
  );
}

export function TodayCard({ lessons, extras, now }) {
  const today = lessons.filter((l) => l.date === now.date);
  const allDone = today.length > 0 && today.every((l) => lessonState(l, now) === "done");
  const tomorrowDate = addDays(now.date, 1);
  const tomorrow = lessons.filter((l) => l.date === tomorrowDate);
  const nextLater = lessons.find((l) => l.date > tomorrowDate);
  const todayExtras = extras.filter((x) => x.date === now.date);

  return (
    <section style={box} aria-label="Today">
      <CardTitle icon={<FiCalendar size={13} />} action={<Link to="/teacher-portal/timetable" className="td-link">Timetable <FiChevronRight size={13} /></Link>}>
        Today{today.length ? ` · ${plural(today.length, "lesson")}` : ""}
      </CardTitle>
      {today.length === 0 && (
        <div className="td-empty">
          <FiCalendar size={18} />
          <span>No lessons today.{!tomorrow.length && nextLater ? ` Your next one is ${shortDate(nextLater.date)} at ${hhmm(nextLater.startTime)}.` : ""}</span>
        </div>
      )}
      {today.map((l) => <LessonRow key={l.key} lesson={l} now={now} />)}
      {todayExtras.map((x) => <ExtraRow key={`${x.kind}-${x.id}`} item={x} />)}
      {(today.length === 0 || allDone) && tomorrow.length > 0 && (
        <>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: BRAND.muted, textTransform: "uppercase", letterSpacing: "0.06em", marginTop: 4 }}>Tomorrow · {plural(tomorrow.length, "lesson")}</div>
          {tomorrow.map((l) => <LessonRow key={l.key} lesson={l} now={now} />)}
        </>
      )}
    </section>
  );
}

function ExtraRow({ item }) {
  return (
    <Link to={item.route} className="td-lesson td-lesson--extra" style={{ textDecoration: "none" }}>
      <div className="td-lesson__time"><strong>{hhmm(item.startTime)}</strong><span>{hhmm(item.endTime)}</span></div>
      <div className="td-lesson__body">
        <strong style={{ fontSize: 14, color: BRAND.ink }}>{item.title}</strong>
        <div style={{ fontSize: 12.5, color: BRAND.muted, marginTop: 2 }}>{[item.subtitle, item.where].filter(Boolean).join(" · ") || "Open it for the details"}</div>
      </div>
      <div className="td-lesson__actions"><FiChevronRight color={BRAND.faint} /></div>
    </Link>
  );
}

// ---------- To do ----------

// Every row: what it is, a line about it, and its one action. Most pressing first.
export function buildTodo(todo, now) {
  if (!todo) return [];
  const rows = [];
  for (const a of todo.attendance || []) {
    rows.push({
      key: `att-${a.key}`, icon: <FiCheckSquare />, tone: "waiting", hubId: a.hubId,
      title: `Take attendance: ${a.className || "class"}`,
      line: `${dayLabel(a.date, now.date)}, ${hhmm(a.startTime)} · ${a.courseName || ""}`,
      to: a.coveringFor ? links.cover(a.coveringFor.coverId) : links.attendance(a), cta: "Take attendance", rank: a.date === now.date ? 1 : 0,
    });
  }
  for (const g of todo.marking?.items || []) {
    rows.push({
      key: `mark-${g.key}`, icon: <FiEdit3 />, tone: g.daysWaiting >= 3 ? "waiting" : "info", hubId: g.hubId,
      title: `Mark ${g.assessmentName}`,
      line: `${g.className} · ${plural(g.count, "piece")} · ${g.daysWaiting === 0 ? "handed in today" : `waiting ${plural(g.daysWaiting, "day")}`}`,
      to: links.marking(g), cta: "Mark", rank: g.daysWaiting >= 3 ? 1 : 3,
    });
  }
  for (const c of todo.covers || []) {
    rows.push({
      key: `cover-${c.id}`, icon: <FiRepeat />, tone: "waiting", hubId: null,
      title: `${c.askedBy || "An educator"} asked you to cover ${c.className || "a class"}`,
      line: `${dayLabel(c.date, now.date)}${c.startTime ? `, ${hhmm(c.startTime)}` : ""} · ${c.courseName || ""}${c.hubName ? ` · ${c.hubName}` : ""}`,
      to: "/teacher-portal/covers", cta: "Answer", rank: 2,
    });
  }
  for (const b of todo.bookings?.toMark || []) {
    rows.push({
      key: `book-${b.id}`, icon: <FiMessageCircle />, tone: "waiting", hubId: b.hubId,
      title: `Say how the mentor session went${b.learnerName ? ` with ${b.learnerName}` : ""}`,
      line: `${dayLabel(b.date, now.date)}${b.startTime ? `, ${hhmm(b.startTime)}` : ""}${b.courseName ? ` · ${b.courseName}` : ""}`,
      to: `/teacher-portal/bookings/${b.id}`, cta: "Mark it", rank: 2,
    });
  }
  for (const m of todo.parentCheckins?.reportsToWrite || []) {
    rows.push({
      key: `pmc-${m.id}`, icon: <FiUsers />, tone: "waiting", hubId: m.hubId,
      title: `Write the parent check-in report: ${m.family}`,
      line: `${dayLabel(m.date, now.date)} · ${m.className || ""}`,
      to: `/teacher-portal/mentor-checkins/meetings/${m.id}`, cta: "Write report", rank: 2,
    });
  }
  for (const f of todo.followups?.items || []) {
    rows.push({
      key: `fu-${f.id}`, icon: <FiUserCheck />, tone: f.overdue ? "waiting" : "info", hubId: f.hubId,
      title: `Follow up: ${f.learnerName || "a learner"}`,
      line: `${f.reason || ""}${f.className ? ` · ${f.className}` : ""}${f.dueOn ? ` · ${f.overdue ? "was due" : "due"} ${dayLabel(f.dueOn, now.date)}` : ""}`,
      to: `/teacher-portal/follow-ups?case=${f.id}`, cta: "Open", rank: f.overdue ? 2 : 4,
    });
  }
  for (const h of todo.hubCheckins || []) {
    rows.push({
      key: `hc-${h.id}`, icon: <FiHome />, tone: h.kind === "write" ? "waiting" : "info", hubId: h.hubId,
      title: h.kind === "write" ? `Write the hub check-in report: ${h.hubName || "hub"}` : `Hub check-in at ${h.hubName || "a hub"}`,
      line: dayLabel(h.date, now.date),
      to: `/teacher-portal/checkins/sessions/${h.id}`, cta: h.kind === "write" ? "Write report" : "Open", rank: h.kind === "write" ? 2 : 5,
    });
  }
  for (const q of todo.qa?.toReply || []) {
    rows.push({
      key: `qa-${q.id}`, icon: <FiAward />, tone: "info", hubId: q.hubId,
      title: "Read your QA report and reply",
      line: `Sent ${dayLabel(q.date, now.date)}${q.hubName ? ` · ${q.hubName}` : ""}`,
      to: `/teacher-portal/qa/${q.id}`, cta: "Read", rank: 4,
    });
  }
  for (const q of todo.qa?.upcoming || []) {
    rows.push({
      key: `qav-${q.id}`, icon: <FiAward />, tone: "neutral", hubId: q.hubId,
      title: "QA visit coming up",
      line: `${dayLabel(q.date, now.date)}${q.hubName ? ` · ${q.hubName}` : ""}`,
      to: `/teacher-portal/qa/${q.id}`, cta: "See it", rank: 6,
    });
  }
  return rows.sort((a, b) => a.rank - b.rank);
}

const TONE_ICON = {
  waiting: { background: BRAND.goldTint, color: BRAND.goldText },
  info: { background: BRAND.skyTint, color: BRAND.skyText },
  neutral: { background: BRAND.greyTint, color: BRAND.greyText },
};

export function TodoCard({ rows }) {
  const [open, setOpen] = useState(false);
  const LIMIT = 7;
  const shown = open ? rows : rows.slice(0, LIMIT);
  return (
    <section style={box} aria-label="To do">
      <CardTitle icon={<FiCheckCircle size={13} />} count={rows.length}>To do</CardTitle>
      {rows.length === 0 && (
        <div className="td-empty td-empty--good">
          <FiCheckCircle size={18} />
          <span>You&apos;re all caught up. Nothing is waiting for you.</span>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column" }}>
        {shown.map((r) => (
          <Link key={r.key} to={r.to} className="td-todo">
            <span className="td-todo__icon" style={TONE_ICON[r.tone] || TONE_ICON.info}>{r.icon}</span>
            <span className="td-todo__text">
              <strong>{r.title}</strong>
              <span>{r.line}</span>
            </span>
            <span className="td-todo__cta">{r.cta} <FiChevronRight size={13} /></span>
          </Link>
        ))}
      </div>
      {rows.length > LIMIT && (
        <button type="button" onClick={() => setOpen((o) => !o)} style={{ ...BTN.quiet, alignSelf: "flex-start" }}>
          <FiChevronDown size={14} style={{ transform: open ? "rotate(180deg)" : "none" }} /> {open ? "Show fewer" : `Show ${rows.length - LIMIT} more`}
        </button>
      )}
    </section>
  );
}

// ---------- Next up ----------

export function NextUpCard({ lessons, extras, now }) {
  const nextLesson = lessons.find((l) => !l.coveredBy && lessonState(l, now) !== "done");
  const nextExtra = extras.find((x) => x.date > now.date || (x.date === now.date && toMinutes(x.endTime || x.startTime) > now.minutes));
  const lessonFirst = nextLesson && (!nextExtra || `${nextLesson.date} ${hhmm(nextLesson.startTime)}` <= `${nextExtra.date} ${hhmm(nextExtra.startTime)}`);

  if (!nextLesson && !nextExtra) {
    return (
      <section className="td-next" aria-label="Next up">
        <span className="td-next__label">Next up</span>
        <strong style={{ fontSize: 17 }}>Nothing on the timetable in the next two weeks</strong>
        <span style={{ fontSize: 13, opacity: 0.85 }}>Once your classes have lessons set, the next one shows here.</span>
      </section>
    );
  }
  if (!lessonFirst) {
    const x = nextExtra;
    return (
      <section className="td-next" aria-label="Next up">
        <span className="td-next__label">Next up · {x.date === now.date ? `Today at ${hhmm(x.startTime)}` : `${dayLabel(x.date, now.date)} at ${hhmm(x.startTime)}`}</span>
        <strong style={{ fontSize: 18 }}>{x.title}</strong>
        <span style={{ fontSize: 13, opacity: 0.85 }}>{[x.subtitle, x.where].filter(Boolean).join(" · ")}</span>
        <div className="td-next__actions"><Link to={x.route} style={{ ...BTN.gold }}>Open <FiChevronRight size={14} /></Link></div>
      </section>
    );
  }
  const l = nextLesson;
  const state = lessonState(l, now);
  const live = state === "on_now" || state === "soon";
  return (
    <section className={`td-next${state === "on_now" ? " td-next--live" : ""}`} aria-label="Next up">
      <span className="td-next__label"><FiClock size={12} /> {state === "on_now" ? whenText(l, now) : `Next up · ${whenText(l, now)}`}</span>
      <strong style={{ fontSize: 19, lineHeight: 1.25 }}>{l.className}</strong>
      <span style={{ fontSize: 13.5, opacity: 0.92 }}>
        {l.courseName}{l.sessionNumber ? ` · Session ${l.sessionNumber}${l.sessionCount ? ` of ${l.sessionCount}` : ""}` : ""}{l.sessionTitle ? `: ${l.sessionTitle}` : ""}
      </span>
      <span style={{ fontSize: 12.5, opacity: 0.8, display: "flex", gap: 12, flexWrap: "wrap" }}>
        {l.hubName && <span className="td-meta"><FiHome size={12} /> {l.hubName}</span>}
        {l.room && <span className="td-meta"><FiMapPin size={12} /> {l.room}</span>}
        {l.online && <span className="td-meta"><FiVideo size={12} /> Online</span>}
      </span>
      <div className="td-next__actions">
        {l.meetingLink && <a href={l.meetingLink} target="_blank" rel="noopener noreferrer" style={live ? { ...BTN.quiet, background: "#fff", color: BRAND.navy, borderColor: "#fff" } : { ...BTN.quiet, background: "rgba(255,255,255,0.12)", color: "#fff", borderColor: "rgba(255,255,255,0.35)" }}><FiVideo size={14} /> Join</a>}
        {l.coveringFor
          ? <Link to={links.cover(l.coveringFor.coverId)} style={BTN.gold}>Open cover page</Link>
          : state === "on_now" && !l.attendanceTaken
            ? <Link to={links.attendance(l)} style={BTN.gold}><FiCheckSquare size={14} /> Take attendance</Link>
            : <Link to={links.plan(l)} style={{ ...BTN.quiet, background: "rgba(255,255,255,0.12)", color: "#fff", borderColor: "rgba(255,255,255,0.35)" }}><FiBookOpen size={14} /> Open plan</Link>}
      </div>
    </section>
  );
}

// ---------- My classes ----------

export function ClassesCard({ classes }) {
  const [all, setAll] = useState(false);
  const LIMIT = 6;
  const shown = all ? classes : classes.slice(0, LIMIT);
  return (
    <section style={box} aria-label="My classes">
      <CardTitle icon={<FiUsers size={13} />} action={<Link to="/teacher-portal/course-content" className="td-link">Course content <FiChevronRight size={13} /></Link>}>My classes · {classes.length}</CardTitle>
      {classes.length === 0 && <div className="td-empty"><FiUsers size={18} /><span>No classes yet. Your admin links you to classes.</span></div>}
      <div className="td-classes">
        {shown.map((c) => {
          const ended = c.run?.state === "ended";
          const waiting = [c.waiting.attendance ? `${plural(c.waiting.attendance, "register")} missing` : null, c.waiting.marking ? `${c.waiting.marking} to mark` : null].filter(Boolean).join(" · ");
          return (
            <Link key={c.id} to={links.cls(c)} className={`td-class${ended ? " td-class--ended" : ""}`}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                {waiting && <span className="td-dot" aria-hidden />}
                <strong className="td-ellipsis" style={{ fontSize: 13.5, color: BRAND.ink }}>{c.name}</strong>
                {ended && <span style={pill("neutral", { padding: "0 7px", fontSize: 10 })}>Run ended</span>}
              </span>
              <span style={{ fontSize: 12, color: BRAND.muted }}>{[c.hubName, plural(c.learnerCount, "learner")].filter(Boolean).join(" · ")}</span>
              {c.courses.map((k) => (
                <span key={k.id} className="td-progress" title={`${k.done} of ${k.total} sessions so far`}>
                  <span className="td-ellipsis" style={{ fontSize: 11.5, color: BRAND.inkSoft }}>{k.name}</span>
                  <span className="td-bar"><span style={{ width: `${k.total ? Math.round((k.done / k.total) * 100) : 0}%` }} /></span>
                  <span style={{ fontSize: 11, color: BRAND.muted, whiteSpace: "nowrap" }}>{k.total ? `${k.done} of ${k.total}` : "No sessions"}</span>
                </span>
              ))}
              {waiting && <span style={{ fontSize: 11.5, fontWeight: 800, color: BRAND.goldText }}>{waiting}</span>}
            </Link>
          );
        })}
      </div>
      {classes.length > LIMIT && (
        <button type="button" onClick={() => setAll((o) => !o)} style={{ ...BTN.quiet, alignSelf: "flex-start" }}>
          {all ? "Show fewer" : `All ${classes.length} classes`}
        </button>
      )}
    </section>
  );
}

// ---------- This week ----------

export function WeekCard({ week, hubFilter, now }) {
  const counts = week.map((d) => ({
    ...d,
    lessons: Object.entries(d.byHub || {}).reduce((n, [hub, c]) => (!hubFilter || hub === hubFilter ? n + c : n), 0),
  }));
  const total = counts.reduce((n, d) => n + d.lessons, 0);
  return (
    <section style={box} aria-label="This week">
      <CardTitle icon={<FiCalendar size={13} />} action={<Link to="/teacher-portal/timetable" className="td-link">Timetable <FiChevronRight size={13} /></Link>}>
        This week · {plural(total, "lesson")}
      </CardTitle>
      <div className="td-week">
        {counts.map((d) => {
          const isToday = d.date === now.date;
          const past = d.date < now.date;
          return (
            <div key={d.date} className={`td-week__day${isToday ? " is-today" : ""}${past ? " is-past" : ""}`} title={`${longDate(d.date)}: ${plural(d.lessons, "lesson")}${d.other ? `, ${d.other} other` : ""}`}>
              <span>{weekday(d.date).slice(0, 3)}</span>
              <strong>{d.date.slice(8, 10).replace(/^0/, "")}</strong>
              <em>{d.lessons || "·"}</em>
              {d.other > 0 && <i aria-hidden />}
            </div>
          );
        })}
      </div>
      <span style={{ fontSize: 11.5, color: BRAND.faint }}>Number of lessons each day. A gold mark means a mentor session or parent check-in too.</span>
    </section>
  );
}

// ---------- Your month ----------

export function MonthCard({ month }) {
  if (!month) return null;
  const rating = month.rating?.average != null ? `${Number(month.rating.average).toFixed(1)}` : null;
  const figures = [
    { icon: <FiClock size={14} />, value: `${month.hoursThisMonth || 0} h`, label: "Taught this month" },
    { icon: <FiUsers size={14} />, value: month.learnersTaught || 0, label: "Learners taught" },
    { icon: <FiStar size={14} />, value: rating || "Not yet", label: rating ? `Parent rating (${month.rating.count})` : "Parent rating, from 3 reviews" },
    { icon: <FiCheckCircle size={14} />, value: month.reliability == null ? "Not yet" : `${Math.round(month.reliability)}%`, label: "Sessions held (90 days)" },
  ];
  return (
    <section style={box} aria-label="Your month">
      <CardTitle icon={<FiStar size={13} />} action={<Link to="/teacher-portal/profile" className="td-link">My profile <FiChevronRight size={13} /></Link>}>Your month</CardTitle>
      <div className="td-figures">
        {figures.map((f) => (
          <div key={f.label} className="td-figure">
            <span style={{ color: BRAND.mid, display: "flex" }}>{f.icon}</span>
            <strong>{f.value}</strong>
            <span>{f.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------- Latest announcement ----------

export function AnnouncementCard({ announcement }) {
  if (!announcement) return null;
  const unread = !announcement.seen;
  return (
    <Link to={`/teacher-portal/announcements/${announcement.id}`} style={{ ...box, textDecoration: "none", gap: 6 }}>
      <CardTitle icon={<FiBell size={13} />}>From the team</CardTitle>
      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {unread && <span className="td-dot" aria-label="Not read yet" />}
        <strong style={{ fontSize: 14, color: BRAND.ink, fontWeight: unread ? 900 : 700 }}>{announcement.title}</strong>
      </span>
      <span style={{ fontSize: 12, color: BRAND.muted }}>
        {announcement.publishedAt ? new Date(announcement.publishedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""}
        {announcement.askAck && !announcement.acked ? " · Asks you to confirm you've read it" : ""}
      </span>
    </Link>
  );
}

// ---------- styles ----------

export const DASHBOARD_CSS = `
.td-page { font-family: ${FONT}; color: ${BRAND.ink}; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.td-grid { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 16px; align-items: start; }
.td-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.td-link { display: inline-flex; align-items: center; gap: 2px; font-size: 12.5px; font-weight: 800; color: ${BRAND.mid}; text-decoration: none; white-space: nowrap; }
.td-link:hover { text-decoration: underline; }
.td-meta { display: inline-flex; align-items: center; gap: 4px; }
.td-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.td-empty { display: flex; align-items: center; gap: 10px; padding: 14px; border-radius: 12px; background: ${BRAND.canvas}; color: ${BRAND.muted}; font-size: 13.5px; font-weight: 600; }
.td-empty--good { background: ${BRAND.skyTint}; color: ${BRAND.navy}; }
.td-dot { width: 8px; height: 8px; border-radius: 50%; background: ${BRAND.gold}; flex-shrink: 0; display: inline-block; }

.td-lesson { display: grid; grid-template-columns: 58px minmax(0, 1fr) auto; gap: 14px; align-items: center; padding: 12px 14px; border-radius: 12px; border: 1px solid ${BRAND.line}; background: #fff; }
.td-lesson--on_now { border-color: ${BRAND.skyBorder}; background: ${BRAND.skyTint}; box-shadow: inset 3px 0 0 ${BRAND.mid}; }
.td-lesson--soon { box-shadow: inset 3px 0 0 ${BRAND.gold}; }
.td-lesson--done { background: ${BRAND.canvas}; }
.td-lesson--done .td-lesson__time strong { color: ${BRAND.faint}; }
.td-lesson--extra { border-style: dashed; }
.td-lesson--extra:hover { border-color: ${BRAND.skyBorder}; }
.td-lesson__time { display: flex; flex-direction: column; line-height: 1.2; }
.td-lesson__time strong { font-size: 15px; color: ${BRAND.navy}; }
.td-lesson__time span { font-size: 11.5px; color: ${BRAND.faint}; }
.td-lesson__actions { display: flex; gap: 8px; align-items: center; justify-content: flex-end; flex-wrap: wrap; }

.td-todo { display: flex; align-items: center; gap: 12px; padding: 11px 4px; border-top: 1px solid ${BRAND.line}; text-decoration: none; color: inherit; }
.td-todo:first-child { border-top: 0; }
.td-todo:hover .td-todo__cta { text-decoration: underline; }
.td-todo__icon { width: 34px; height: 34px; border-radius: 10px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 16px; }
.td-todo__text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.td-todo__text strong { font-size: 13.5px; color: ${BRAND.ink}; overflow: hidden; text-overflow: ellipsis; }
.td-todo__text span { font-size: 12px; color: ${BRAND.muted}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.td-todo__cta { display: inline-flex; align-items: center; gap: 2px; font-size: 12.5px; font-weight: 800; color: ${BRAND.mid}; white-space: nowrap; }

.td-next { border-radius: 16px; padding: 18px 20px; color: #fff; display: flex; flex-direction: column; gap: 6px; background: linear-gradient(135deg, ${BRAND.navyDeep} 0%, ${BRAND.navy} 60%, ${BRAND.mid} 100%); min-width: 0; }
.td-next--live { background: linear-gradient(135deg, ${BRAND.navy} 0%, ${BRAND.mid} 70%, ${BRAND.sky} 100%); }
.td-next__label { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: ${BRAND.gold}; }
.td-next__actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }

.td-classes { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 10px; }
.td-class { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; border: 1px solid ${BRAND.line}; border-radius: 12px; background: ${BRAND.canvas}; text-decoration: none; min-width: 0; transition: border-color 0.15s ease, background 0.15s ease; }
.td-class:hover { border-color: ${BRAND.skyBorder}; background: #fff; }
.td-class:hover strong { color: ${BRAND.mid} !important; }
.td-class--ended { opacity: 0.7; }
.td-progress { display: grid; grid-template-columns: minmax(0, 1fr) 64px auto; gap: 8px; align-items: center; }
.td-bar { height: 6px; border-radius: 999px; background: ${BRAND.track}; overflow: hidden; display: block; }
.td-bar span { display: block; height: 100%; background: ${BRAND.mid}; border-radius: 999px; }

.td-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.td-week__day { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 2px; border-radius: 10px; background: ${BRAND.canvas}; }
.td-week__day span { font-size: 10.5px; font-weight: 700; color: ${BRAND.muted}; text-transform: uppercase; }
.td-week__day strong { font-size: 13px; color: ${BRAND.ink}; }
.td-week__day em { font-style: normal; font-size: 14px; font-weight: 900; color: ${BRAND.navy}; }
.td-week__day i { position: absolute; top: 6px; right: 6px; width: 6px; height: 6px; border-radius: 50%; background: ${BRAND.gold}; }
.td-week__day.is-past { opacity: 0.55; }
.td-week__day.is-today { background: ${BRAND.navy}; }
.td-week__day.is-today span, .td-week__day.is-today strong, .td-week__day.is-today em { color: #fff; }

.td-figures { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.td-figure { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: 12px; background: ${BRAND.canvas}; min-width: 0; }
.td-figure strong { font-size: 18px; color: ${BRAND.navy}; }
.td-figure > span:last-child { font-size: 11.5px; color: ${BRAND.muted}; }

.td-hubs { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; max-width: 100%; }
.td-hubs::-webkit-scrollbar { display: none; }
.td-hub { border: 1px solid ${BRAND.border}; background: #fff; color: ${BRAND.inkSoft}; border-radius: 999px; padding: 7px 14px; font-size: 12.5px; font-weight: 700; cursor: pointer; white-space: nowrap; font-family: ${FONT}; min-height: 36px; }
.td-hub.is-on { background: ${BRAND.navy}; color: #fff; border-color: ${BRAND.navy}; }

.td-skel { background: linear-gradient(90deg, #f2f4f7 0%, #f8f9fb 50%, #f2f4f7 100%); background-size: 200% 100%; animation: td-shine 1.2s infinite linear; border: 0; }
@keyframes td-shine { from { background-position: 200% 0; } to { background-position: -200% 0; } }

@media (max-width: 1100px) {
  .td-grid { display: flex; flex-direction: column; align-items: stretch; }
  .td-col { display: contents; }
  .td-o-next { order: 1; } .td-o-today { order: 2; } .td-o-todo { order: 3; } .td-o-classes { order: 4; }
  .td-o-week { order: 5; } .td-o-month { order: 6; } .td-o-news { order: 7; }
}
@media (max-width: 640px) {
  .td-lesson { grid-template-columns: 48px minmax(0, 1fr); gap: 10px; padding: 12px; }
  .td-lesson__actions { grid-column: 1 / -1; justify-content: flex-start; }
  .td-todo__cta { display: none; }
  .td-todo__text span { white-space: normal; }
  .td-progress { grid-template-columns: minmax(0, 1fr) 56px auto; }
  .td-classes { grid-template-columns: minmax(0, 1fr); }
}
`;
