import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  FiBarChart2, FiChevronRight, FiGrid, FiHelpCircle, FiLink2, FiMapPin, FiPieChart, FiSettings, FiTarget, FiTrendingUp, FiX, FiCreditCard,
} from "react-icons/fi";
import { BRAND, FONT } from "../../../theme/brand";

// Finding your way round Profit & loss (UX pass, 2 Dec 2026): the tabs in three groups — read the
// results, plan and record, tidy up — each with its icon and a count where something waits; the
// trail back up from a programme or a record; and a "?" beside any word that needs explaining.

export const TAB_GROUPS = [
  {
    key: "results", label: "Results",
    tabs: [
      { key: "overview", label: "Overview", icon: FiGrid },
      { key: "programmes", label: "By programme", icon: FiPieChart },
      { key: "hubs", label: "By hub", icon: FiMapPin },
      { key: "trends", label: "Trends", icon: FiTrendingUp },
    ],
  },
  {
    key: "plan", label: "Plan & record",
    tabs: [
      { key: "budgets", label: "Budgets", icon: FiTarget },
      { key: "costs", label: "Costs paid directly", short: "Costs", icon: FiCreditCard },
    ],
  },
  {
    key: "tidy", label: "Tidy up",
    tabs: [
      { key: "unlinked", label: "Not linked", icon: FiLink2 },
      { key: "settings", label: "Settings", icon: FiSettings },
    ],
  },
];
export const TAB_KEYS = TAB_GROUPS.flatMap((g) => g.tabs.map((t) => t.key));

export const NAV_CSS = `
.pl-nav { display: flex; gap: 6px; align-items: stretch; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; padding: 4px; border-radius: 14px; background: #fff; border: 1.5px solid ${BRAND.border}; }
.pl-nav::-webkit-scrollbar { display: none; }
.pl-nav-group { display: flex; flex-direction: column; gap: 3px; flex-shrink: 0; }
.pl-nav-group + .pl-nav-group { border-left: 1px solid ${BRAND.line}; padding-left: 6px; }
.pl-nav-caption { font-size: 10px; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; color: ${BRAND.faint}; padding: 2px 8px 0; }
.pl-nav-tabs { display: flex; gap: 2px; }
.pl-tab { font: inherit; font-size: 13px; font-weight: 800; display: inline-flex; align-items: center; gap: 7px; padding: 8px 11px; border-radius: 10px; border: 0; background: transparent; color: ${BRAND.muted}; cursor: pointer; white-space: nowrap; min-height: 38px; }
.pl-tab:hover { background: ${BRAND.canvas}; color: ${BRAND.navy}; }
.pl-tab[aria-selected="true"] { background: ${BRAND.navy}; color: #fff; }
.pl-tab:focus-visible { outline: 2px solid ${BRAND.sky}; outline-offset: 1px; }
.pl-badge { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; font-size: 11px; font-weight: 900; background: ${BRAND.goldTint}; color: ${BRAND.goldText}; border: 1px solid ${BRAND.goldBorder}; }
.pl-tab[aria-selected="true"] .pl-badge { background: ${BRAND.gold}; color: ${BRAND.navyDeep}; border-color: ${BRAND.gold}; }
.pl-nav-wrap { position: relative; min-width: 0; }
@media (max-width: 760px) {
  .pl-nav-caption { display: none; }
  .pl-nav-wrap::after { content: ""; position: absolute; top: 2px; right: 2px; bottom: 2px; width: 28px; pointer-events: none; border-radius: 0 12px 12px 0; background: linear-gradient(to right, rgba(255,255,255,0), #fff); }
  .pl-tab .pl-tab-long { display: none; }
}
@media (min-width: 761px) { .pl-tab .pl-tab-short { display: none; } }
.pl-trail { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 13px; color: ${BRAND.muted}; }
.pl-trail a { color: ${BRAND.mid}; font-weight: 800; text-decoration: none; padding: 4px 2px; }
.pl-trail a:hover { text-decoration: underline; }
.pl-help { all: unset; display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 999px; color: ${BRAND.muted}; cursor: pointer; vertical-align: middle; }
.pl-help:hover, .pl-help[aria-expanded="true"] { color: ${BRAND.navy}; background: ${BRAND.skyTint}; }
.pl-help:focus-visible { outline: 2px solid ${BRAND.sky}; }
.wb-tile .pl-help { width: 18px; height: 18px; margin: -4px 0; }
@media (max-width: 640px) {
  .pl .wb-tile > div:nth-child(2) { font-size: 20px !important; overflow-wrap: anywhere; }
}
`;

// The tabs. `counts` = { [tabKey]: n } shown as a badge (something waiting there).
export function PnlNav({ tab, onChange, counts = {} }) {
  const refs = useRef({});
  // The open tab scrolls into view on a phone.
  useEffect(() => { refs.current[tab]?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [tab]);
  const keyNav = (e) => {
    if (!["ArrowRight", "ArrowLeft"].includes(e.key)) return;
    const i = TAB_KEYS.indexOf(tab);
    const next = TAB_KEYS[(i + (e.key === "ArrowRight" ? 1 : -1) + TAB_KEYS.length) % TAB_KEYS.length];
    onChange(next);
    setTimeout(() => refs.current[next]?.focus(), 0);
  };
  return (
    <div className="pl-nav-wrap">
      <nav className="pl-nav" role="tablist" aria-label="Profit & loss" onKeyDown={keyNav}>
        {TAB_GROUPS.map((g) => (
          <div key={g.key} className="pl-nav-group" role="presentation">
            <span className="pl-nav-caption" aria-hidden>{g.label}</span>
            <div className="pl-nav-tabs" role="presentation">
              {g.tabs.map((t) => {
                const Icon = t.icon;
                const n = counts[t.key];
                return (
                  <button key={t.key} ref={(el) => { refs.current[t.key] = el; }} type="button" role="tab" className="pl-tab" aria-selected={tab === t.key} tabIndex={tab === t.key ? 0 : -1} onClick={() => onChange(t.key)}>
                    <Icon size={15} aria-hidden />
                    {t.short ? <><span className="pl-tab-long">{t.label}</span><span className="pl-tab-short">{t.short}</span></> : t.label}
                    {n > 0 && <span className="pl-badge" aria-label={`${n} waiting`}>{n > 99 ? "99+" : n}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );
}

// "Profit & loss › Bootcamps › sample bootcamp 101" — every step but the last opens.
export function Trail({ steps }) {
  return (
    <nav className="pl-trail" aria-label="You are here">
      <FiBarChart2 size={14} aria-hidden style={{ color: BRAND.mid }} />
      {steps.map((s, i) => (
        <span key={`${s.label}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, minWidth: 0 }}>
          {i > 0 && <FiChevronRight size={13} aria-hidden />}
          {s.to && i < steps.length - 1 ? <Link to={s.to}>{s.label}</Link> : <span aria-current={i === steps.length - 1 ? "page" : undefined} style={{ fontWeight: 700, color: BRAND.inkSoft, overflowWrap: "anywhere" }}>{s.label}</span>}
        </span>
      ))}
    </nav>
  );
}

// Words that need explaining, in one place.
export const GLOSSARY = {
  earned: { title: "Earned view", text: "Counts money on the day it's owed: invoices when issued (paid or not), teaching pay when a claim is approved, a mentor's pay on the session day, expenses on the day spent. Shows whether the work is profitable." },
  cash: { title: "Cash view", text: "Counts money on the day it actually moved: payments received, claims and costs paid. Payments made with family credits, affiliate credit or hub credit move no money and are left out. Shows what happened to the bank balance." },
  basis: { title: "Earned or Cash?", text: "Earned counts money when it's owed (invoices issued, costs approved): is the work profitable? Cash counts it when it moves (payments in, money paid out): what happened to the bank balance?" },
  margin: { title: "Margin", text: "Profit as a share of money in. 40% means KSh 40 of every KSh 100 that came in was left after costs." },
  overheads: { title: "Overheads", text: "Costs for the whole organisation rather than one programme: rent, the central team, QA visits and check-ins, enquiries, general work. Settings can share them out across programmes." },
  unlinked: { title: "Not linked", text: "Money that doesn't say what it was for, so no programme carries it. Link an expense from its claim, an invoice from its page, or give its category a default programme in Settings." },
  profit: { title: "Profit", text: "Money in minus every cost: teaching pay, mentor pay, partner hubs' share, affiliate commissions, expense claims and costs paid directly." },
};

// A "?" that explains a word. The note floats beside it and stays on screen; Escape, a click
// elsewhere or the button again closes it.
export function HelpTip({ term, label }) {
  const entry = GLOSSARY[term];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const box = useRef(null);
  const place = () => {
    if (!btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12));
    setPos({ left, top: r.bottom + 8, width });
  };
  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!btn.current?.contains(e.target) && !box.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    // Phones fire scroll on a tap and the app scrolls in an inner panel: the note moves with its
    // button rather than closing.
    const follow = () => place();
    document.addEventListener("mousedown", away);
    document.addEventListener("touchstart", away);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); document.removeEventListener("keydown", key); window.removeEventListener("scroll", follow, true); window.removeEventListener("resize", follow); };
  }, [open]);
  if (!entry) return null;
  return (
    <>
      <button ref={btn} type="button" className="pl-help" aria-label={label || `What is ${entry.title}?`} aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}>
        <FiHelpCircle size={14} />
      </button>
      {open && pos && createPortal(
        <div ref={box} role="note" style={{ position: "fixed", zIndex: 10050, left: pos.left, top: pos.top, width: pos.width, boxSizing: "border-box", background: BRAND.navyDeep, color: "#fff", borderRadius: 12, padding: "11px 34px 12px 13px", fontFamily: FONT, fontSize: 13, lineHeight: 1.5, boxShadow: "0 12px 30px rgba(15,23,42,.28)", textTransform: "none", letterSpacing: "normal", fontWeight: 500 }}>
          <div style={{ fontWeight: 900, marginBottom: 3 }}>{entry.title}</div>
          {entry.text}
          <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{ all: "unset", position: "absolute", top: 8, right: 8, width: 22, height: 22, display: "grid", placeItems: "center", cursor: "pointer", borderRadius: 6 }}><FiX size={14} /></button>
        </div>,
        document.body,
      )}
    </>
  );
}
