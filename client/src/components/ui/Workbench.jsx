import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiBell, FiCheck, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { BRAND, FONT, TONES } from "../../theme/brand";

/* ──────────────────────────────────────────────────────────────────────────
 * The admin's work pages (1 Dec 2026) — Quality Assurance and Parent–Mentor
 * Check-ins are laid out the same way, so learning one teaches the other:
 *
 *   PageHeader   a slim title line with the page's main action (no banner)
 *   KpiTiles     the figures that matter, each opening the list behind it
 *   TodoSection  a card of rows that need someone, each row with its action
 *   StatePill    ONE set of words and colours for where a thing stands
 *   RemindButton "Remind" → "Reminded today" (the server sends once a day)
 *   WorkCalendar a month of dated things; a list on phones
 *   SelectionBar what to do with the rows ticked in a table
 *
 * Colours come from theme/brand.js: gold for "waiting / needs you", navy and
 * sky for good and informative, grey for neutral. Red is never a state.
 * ────────────────────────────────────────────────────────────────────────── */

export const WB_CSS = `
  .wb { font-family: ${FONT}; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .wb-tiles { display: grid; gap: 10px; grid-template-columns: repeat(2, 1fr); }
  @media (min-width: 700px) { .wb-tiles { grid-template-columns: repeat(3, 1fr); } }
  @media (min-width: 1100px) { .wb-tiles { grid-template-columns: repeat(var(--wb-tiles, 5), 1fr); } }
  .wb-tile { text-align: left; border-radius: 14px; padding: 12px 14px; background: #fff; border: 1.5px solid ${BRAND.border}; font-family: ${FONT}; min-width: 0; transition: border-color 140ms ease, box-shadow 140ms ease, transform 140ms ease; }
  button.wb-tile { cursor: pointer; }
  button.wb-tile:hover, button.wb-tile:focus-visible { border-color: ${BRAND.skyBorder}; box-shadow: 0 6px 16px rgba(37,71,106,0.08); transform: translateY(-1px); }
  .wb-tile[aria-pressed="true"] { border-color: ${BRAND.navy}; box-shadow: 0 0 0 1px ${BRAND.navy}; }
  .wb-two { display: grid; gap: 16px; grid-template-columns: 100%; align-items: start; }
  @media (min-width: 1100px) { .wb-two { grid-template-columns: minmax(0, 1fr) 340px; } .wb-rail { position: sticky; top: 12px; } }
  .wb-rail { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .wb-row { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-top: 1px solid ${BRAND.line}; flex-wrap: wrap; }
  .wb-row-main { flex: 1 1 260px; min-width: 0; }
  .wb-row-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .wb-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border-radius: 9px; border: 1.5px solid ${BRAND.border}; background: #fff; color: ${BRAND.navy}; font-size: 12.5px; font-weight: 700; font-family: ${FONT}; cursor: pointer; white-space: nowrap; text-decoration: none; }
  .wb-btn:hover:not(:disabled), .wb-btn:focus-visible { border-color: ${BRAND.skyBorder}; background: ${BRAND.skyTint}; }
  .wb-btn:disabled { opacity: 0.6; cursor: default; }
  .wb-btn-primary { background: ${BRAND.navy}; border-color: ${BRAND.navy}; color: #fff; }
  .wb-btn-primary:hover:not(:disabled), .wb-btn-primary:focus-visible { background: ${BRAND.navyDeep}; border-color: ${BRAND.navyDeep}; color: #fff; }
  .wb-btn-gold { background: ${BRAND.gold}; border-color: ${BRAND.gold}; color: ${BRAND.navyDeep}; }
  .wb-btn-gold:hover:not(:disabled), .wb-btn-gold:focus-visible { background: #f5a51f; border-color: #f5a51f; color: ${BRAND.navyDeep}; }
  .wb-btn-quiet { border-color: transparent; background: transparent; }
  .wb-btn-danger { color: ${BRAND.danger}; }
  .wb-btn-danger:hover:not(:disabled) { border-color: ${BRAND.dangerBorder}; background: ${BRAND.dangerTint}; }
  .wb-cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border-top: 1px solid ${BRAND.line}; border-left: 1px solid ${BRAND.line}; }
  .wb-cal-head { padding: 8px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: ${BRAND.muted}; border-right: 1px solid ${BRAND.line}; border-bottom: 1px solid ${BRAND.line}; background: ${BRAND.canvas}; }
  .wb-cal-day { min-height: 104px; padding: 6px; border-right: 1px solid ${BRAND.line}; border-bottom: 1px solid ${BRAND.line}; background: #fff; text-align: left; font-family: ${FONT}; cursor: pointer; display: flex; flex-direction: column; gap: 3px; min-width: 0; border-top: 0; border-left: 0; }
  .wb-cal-day:hover, .wb-cal-day:focus-visible { background: ${BRAND.canvas}; }
  .wb-cal-day[data-out="true"] { background: #FAFBFC; color: ${BRAND.faint}; }
  .wb-cal-day[aria-pressed="true"] { box-shadow: inset 0 0 0 2px ${BRAND.navy}; }
  .wb-cal-item { display: block; font-size: 11px; font-weight: 700; line-height: 1.3; padding: 2px 6px; border-radius: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wb-selbar { position: sticky; bottom: 10px; z-index: 5; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 14px; border-radius: 14px; background: ${BRAND.navyDeep}; color: #fff; box-shadow: 0 10px 30px rgba(17,24,39,0.25); }
  .wb-selbar .wb-btn { border-color: rgba(255,255,255,0.3); background: transparent; color: #fff; }
  .wb-selbar .wb-btn:hover:not(:disabled) { background: rgba(255,255,255,0.12); }
  .wb-selbar .wb-btn-gold { background: ${BRAND.gold}; border-color: ${BRAND.gold}; color: ${BRAND.navyDeep}; }
  .wb-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .wb-table th { text-align: left; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: ${BRAND.muted}; padding: 10px 12px; background: ${BRAND.canvas}; border-bottom: 1px solid ${BRAND.line}; white-space: nowrap; }
  .wb-table th button { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
  .wb-table td { padding: 10px 12px; border-bottom: 1px solid ${BRAND.line}; vertical-align: middle; color: ${BRAND.inkSoft}; }
  .wb-table tr:hover td { background: #FAFCFE; }
  .wb-table input[type="checkbox"] { width: 18px; height: 18px; accent-color: ${BRAND.navy}; cursor: pointer; }
  .wb-scroll { overflow-x: auto; }
  @media (max-width: 700px) {
    .wb-cal-day { min-height: 58px; }
    .wb-cal-item { display: none; }
    .wb-cal-dots { display: flex !important; }
    .wb-row { padding: 12px; }
    .wb-hide-phone { display: none !important; }
    /* The tab bars wrap onto a second line instead of hiding tabs off the side. */
    .wb .ui-tab-scroll { flex-wrap: wrap; overflow-x: visible !important; width: auto !important; }
  }
`;
export function WorkbenchStyles() {
  return <style>{WB_CSS}</style>;
}

const surface = { background: "#fff", borderRadius: 16, border: `1.5px solid ${BRAND.border}`, minWidth: 0 };
export const wbCard = surface;

// ---- One set of states for both modules ----

// The words and colours for where a QA visit or a check-in stands (the legend shows them).
export const WORK_STATES = {
  upcoming: { label: "Upcoming", ...TONES.info, bar: BRAND.sky },
  today: { label: "Today", ...TONES.waiting, bar: "#FDD89A" },
  due_today: { label: "Due today", ...TONES.waiting, bar: "#FDD89A" },
  overdue: { label: "Overdue", bg: BRAND.gold, color: BRAND.navyDeep, border: BRAND.gold, bar: BRAND.gold },
  with_parent: { label: "With the parent", ...TONES.strong, bar: BRAND.navy },
  done: { label: "Done", ...TONES.good, bar: BRAND.mid },
  missed: { label: "Missed", bg: "#E5E7EB", color: BRAND.inkSoft, border: "#D1D5DB", bar: "#9CA3AF" },
  cancelled: { label: "Cancelled", ...TONES.neutral, bar: "#D1D5DB" },
};
export const STATE_HELP = {
  upcoming: "Planned, not happened yet",
  today: "Happening today",
  due_today: "Its day is today — the report can be written",
  overdue: "Its day has passed and the report isn't in",
  with_parent: "Report written, waiting for the parent to approve it",
  done: "Report finished",
  missed: "Didn't happen",
  cancelled: "Called off",
};

export function StatePill({ state, label, children }) {
  const look = WORK_STATES[state] || WORK_STATES.upcoming;
  return (
    <span title={STATE_HELP[state]} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 10px", borderRadius: 999, background: look.bg, color: look.color, border: `1px solid ${look.border}`, fontSize: 11.5, fontWeight: 800, whiteSpace: "nowrap" }}>
      {label || look.label}{children}
    </span>
  );
}

export function StateLegend({ states }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", alignItems: "center", fontSize: 12, color: BRAND.muted }}>
      {states.map((s) => (
        <span key={s} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <StatePill state={s} /> <span className="wb-hide-phone">{STATE_HELP[s]}</span>
        </span>
      ))}
    </div>
  );
}

// ---- Page parts ----

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div style={{ minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: BRAND.ink, letterSpacing: "-0.3px" }}>{title}</h1>
        {subtitle && <p style={{ margin: "4px 0 0", fontSize: 13, color: BRAND.muted, lineHeight: 1.5, maxWidth: 720 }}>{subtitle}</p>}
      </div>
      {actions && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}


// The figures that matter; each opens the list behind it.
export function KpiTiles({ tiles, loading = false }) {
  return (
    <div className="wb-tiles" style={{ "--wb-tiles": tiles.length }}>
      {tiles.map((t) => {
        const Tag = t.onClick ? "button" : "div";
        const Icon = t.icon;
        const hot = t.tone === "waiting" && Number(t.value) > 0;
        return (
          <Tag key={t.key} type={t.onClick ? "button" : undefined} className="wb-tile" onClick={t.onClick} aria-pressed={t.onClick ? Boolean(t.active) : undefined}
            style={{ background: hot ? "#FFFCF5" : "#fff" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 800, letterSpacing: "0.05em", textTransform: "uppercase", color: BRAND.muted }}>
              {Icon && <Icon size={13} />} <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.label}</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 26, fontWeight: 900, color: hot ? BRAND.goldText : BRAND.ink, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{loading ? "–" : t.value}</div>
            {t.hint && <div style={{ marginTop: 5, fontSize: 11.5, color: BRAND.muted, lineHeight: 1.35 }}>{t.hint}</div>}
          </Tag>
        );
      })}
    </div>
  );
}

// A card of rows that need someone. `count` shows beside the title; `empty` when there are none.
export function TodoSection({ icon: Icon, title, count, hint, action, children, empty, tone = "waiting" }) {
  const hot = tone === "waiting" && count > 0;
  return (
    <section style={{ ...surface, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", flexWrap: "wrap" }}>
        {Icon && (
          <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 10, display: "grid", placeItems: "center", background: hot ? BRAND.goldTint : BRAND.skyTint, color: hot ? BRAND.goldText : BRAND.navy, flexShrink: 0 }}><Icon size={16} /></span>
        )}
        <div style={{ minWidth: 0, flex: "1 1 220px" }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: BRAND.ink, display: "flex", alignItems: "center", gap: 8 }}>
            {title}
            {count != null && <span style={{ fontSize: 11.5, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: hot ? BRAND.gold : BRAND.greyTint, color: hot ? BRAND.navyDeep : BRAND.greyText }}>{count}</span>}
          </h2>
          {hint && <p style={{ margin: "2px 0 0", fontSize: 12.5, color: BRAND.muted }}>{hint}</p>}
        </div>
        {action}
      </div>
      {count === 0 || (Array.isArray(children) && children.length === 0) ? (
        <p style={{ margin: 0, padding: "12px 16px 16px", borderTop: `1px solid ${BRAND.line}`, fontSize: 13, color: BRAND.muted, display: "flex", alignItems: "center", gap: 8 }}>
          <FiCheck size={14} color={BRAND.mid} /> {empty || "Nothing here — all clear."}
        </p>
      ) : children}
    </section>
  );
}

export function TodoRow({ children, actions, highlight = false }) {
  return (
    <div className="wb-row" style={highlight ? { background: "#FFFCF5" } : undefined}>
      <div className="wb-row-main">{children}</div>
      {actions && <div className="wb-row-actions">{actions}</div>}
    </div>
  );
}

// A row's title line and its details line.
export function RowTitle({ to, children, extra }) {
  const text = <strong style={{ fontSize: 14, color: BRAND.ink }}>{children}</strong>;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      {to ? <Link to={to} style={{ textDecoration: "none" }}>{text}</Link> : text}
      {extra}
    </div>
  );
}
export function RowMeta({ children }) {
  return <div style={{ marginTop: 3, fontSize: 12.5, color: BRAND.muted, display: "flex", gap: "4px 12px", flexWrap: "wrap", alignItems: "center" }}>{children}</div>;
}

// ---- Reminders ----

const kenyaDay = (moment) => (moment ? new Date(new Date(moment).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10) : null);
export const kenyaToday = () => kenyaDay(Date.now());

export function remindedText(at) {
  if (!at) return null;
  const days = Math.round((Date.parse(`${kenyaToday()}T00:00:00Z`) - Date.parse(`${kenyaDay(at)}T00:00:00Z`)) / 86400000);
  return days <= 0 ? "Reminded today" : days === 1 ? "Reminded yesterday" : `Reminded ${days} days ago`;
}

// "Remind" — or "Reminded today" once sent (the server sends at most one a day).
export function RemindButton({ remindedAt, onRemind, pending = false, label = "Remind", title }) {
  const today = kenyaDay(remindedAt) === kenyaToday();
  const said = remindedText(remindedAt);
  return (
    <button type="button" className="wb-btn" disabled={pending || today} onClick={onRemind} title={title || (said && !today ? said : undefined)}>
      {today ? <FiCheck size={13} /> : <FiBell size={13} />}
      {pending ? "Sending…" : today ? "Reminded today" : label}
    </button>
  );
}

// ---- A stacked bar (where a group of things stands) ----

export function StackedBar({ parts, total, label }) {
  const sum = total ?? parts.reduce((n, p) => n + p.value, 0);
  return (
    <div>
      <div role="img" aria-label={label || parts.map((p) => `${p.value} ${p.label}`).join(", ")} style={{ display: "flex", height: 10, borderRadius: 6, overflow: "hidden", background: BRAND.track }}>
        {sum > 0 && parts.filter((p) => p.value > 0).map((p) => {
          const look = WORK_STATES[p.state] || {};
          return <div key={p.state} title={`${p.value} ${p.label || look.label}`} style={{ width: `${(p.value / sum) * 100}%`, background: look.bar }} />;
        })}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", marginTop: 8, fontSize: 12, color: BRAND.muted }}>
        {parts.map((p) => (
          <span key={p.state} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 3, background: (WORK_STATES[p.state] || {}).bar }} />
            <strong style={{ color: BRAND.ink }}>{p.value}</strong> {p.label || (WORK_STATES[p.state] || {}).label}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---- The bar for ticked rows ----

export function SelectionBar({ count, noun = "selected", onClear, children }) {
  if (!count) return null;
  return (
    <div className="wb-selbar" role="region" aria-label="Selected rows">
      <strong style={{ fontSize: 13.5 }}>{count} {noun}</strong>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", flex: 1 }}>{children}</div>
      <button type="button" className="wb-btn" onClick={onClear}>Clear</button>
    </div>
  );
}

// ---- A month of dated things ----

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const monthOf = (date) => (date || kenyaToday()).slice(0, 7);
export function monthRange(month) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const last = new Date(y, m, 0);
  return { from: ymd(first), to: ymd(last) };
}
const shiftMonth = (month, by) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function useIsWide(px = 700) {
  const query = `(min-width: ${px}px)`;
  const [wide, setWide] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : true));
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [query]);
  return wide;
}

// `items`: [{ id, date "YYYY-MM-DD", time?, title, subtitle?, state, to }]. A month grid (each day's
// first three, then "+N"); pick a day to list everything on it. Phones show the month as a list.
export function WorkCalendar({ month, onMonthChange, items = [], isLoading = false, filters, legend }) {
  const wide = useIsWide(700);
  const [picked, setPicked] = useState(null);
  const byDay = useMemo(() => {
    const map = new Map();
    for (const it of [...items].sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")))) {
      (map.get(it.date) || map.set(it.date, []).get(it.date)).push(it);
    }
    return map;
  }, [items]);
  const today = kenyaToday();
  const cells = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return ymd(d); })
      .filter((date, i, all) => i < 35 || all.slice(35).some((x) => x.slice(0, 7) === month));
  }, [month]);
  const title = new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const dayList = picked ? byDay.get(picked) || [] : null;
  const listDays = [...byDay.entries()].filter(([d]) => d.slice(0, 7) === month);

  return (
    <section style={{ ...surface, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button type="button" className="wb-btn" aria-label="Previous month" onClick={() => { setPicked(null); onMonthChange(shiftMonth(month, -1)); }}><FiChevronLeft size={15} /></button>
          <button type="button" className="wb-btn" aria-label="Next month" onClick={() => { setPicked(null); onMonthChange(shiftMonth(month, 1)); }}><FiChevronRight size={15} /></button>
          <h2 style={{ margin: "0 0 0 4px", fontSize: 16, fontWeight: 800, color: BRAND.ink }}>{title}</h2>
          {month !== monthOf() && <button type="button" className="wb-btn wb-btn-quiet" onClick={() => { setPicked(null); onMonthChange(monthOf()); }}>This month</button>}
        </div>
        <div style={{ flex: 1 }} />
        {filters}
      </div>
      {isLoading && <p style={{ margin: 0, padding: "0 14px 12px", fontSize: 12.5, color: BRAND.muted }}>Loading…</p>}
      {wide ? (
        <div className="wb-cal">
          {WEEK.map((w) => <div key={w} className="wb-cal-head">{w}</div>)}
          {cells.map((date) => {
            const list = byDay.get(date) || [];
            const out = date.slice(0, 7) !== month;
            return (
              <button key={date} type="button" className="wb-cal-day" data-out={out} aria-pressed={picked === date} onClick={() => setPicked(picked === date ? null : date)} aria-label={`${date}: ${list.length} item${list.length === 1 ? "" : "s"}`}>
                <span style={{ fontSize: 12, fontWeight: 800, color: date === today ? "#fff" : out ? BRAND.faint : BRAND.inkSoft, background: date === today ? BRAND.navy : "transparent", borderRadius: 999, padding: date === today ? "1px 7px" : 0, alignSelf: "flex-start" }}>{Number(date.slice(8))}</span>
                {list.slice(0, 3).map((it) => {
                  const look = WORK_STATES[it.state] || WORK_STATES.upcoming;
                  return <span key={it.id} className="wb-cal-item" style={{ background: look.bg, color: look.color }} title={`${it.time ? `${it.time} ` : ""}${it.title}`}>{it.time ? `${it.time} ` : ""}{it.title}</span>;
                })}
                {list.length > 3 && <span style={{ fontSize: 11, fontWeight: 700, color: BRAND.mid }}>+{list.length - 3} more</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <div>
          {listDays.length === 0 && !isLoading && <p style={{ margin: 0, padding: "12px 14px 16px", fontSize: 13, color: BRAND.muted }}>Nothing this month.</p>}
          {listDays.map(([date, list]) => <DayList key={date} date={date} items={list} />)}
        </div>
      )}
      {wide && dayList && (
        <div style={{ borderTop: `1px solid ${BRAND.line}` }}>
          {dayList.length ? <DayList date={picked} items={dayList} /> : <p style={{ margin: 0, padding: "12px 14px", fontSize: 13, color: BRAND.muted }}>Nothing on {new Date(`${picked}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}.</p>}
        </div>
      )}
      {legend && <div style={{ padding: "10px 14px 12px", borderTop: `1px solid ${BRAND.line}` }}>{legend}</div>}
    </section>
  );
}

function DayList({ date, items }) {
  return (
    <div>
      <p style={{ margin: 0, padding: "10px 14px 4px", fontSize: 12, fontWeight: 800, color: BRAND.inkSoft, background: BRAND.canvas }}>{new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
      {items.map((it) => (
        <Link key={it.id} to={it.to} className="wb-row" style={{ textDecoration: "none", color: "inherit" }}>
          <span style={{ width: 52, flexShrink: 0, fontSize: 12.5, fontWeight: 800, color: BRAND.inkSoft }}>{it.time || "—"}</span>
          <div className="wb-row-main">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 13.5, color: BRAND.ink }}>{it.title}</strong>
              <StatePill state={it.state} />
            </div>
            {it.subtitle && <div style={{ marginTop: 2, fontSize: 12, color: BRAND.muted }}>{it.subtitle}</div>}
          </div>
        </Link>
      ))}
    </div>
  );
}

// ---- Small things ----

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const lateText = (days) => (days > 0 ? (days === 1 ? "1 day late" : `${days} days late`) : null);
