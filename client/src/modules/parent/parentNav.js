import { FiBell, FiCalendar, FiCreditCard, FiHome, FiLifeBuoy, FiUser } from "react-icons/fi";
import { childLabel } from "./childNames";

// The parent portal's places (4 Dec 2026): Home, each child, Calendar, Mentors, Payments,
// Announcements and Account. Mentors, Payments and Account each hold several pages, shown as tabs
// along the top of the place (ParentSectionLayout); every older address still opens and lights up
// the place it now belongs to.
export const PARENT_SECTIONS = {
  mentors: {
    label: "Mentors",
    tabs: [
      { to: "/parent/bookings", label: "Sessions" },
      { to: "/parent/mentor-checkins", label: "Check-ins" },
      { to: "/parent/mentors", label: "Find a mentor" },
      { to: "/parent/credits", label: "Credits" },
      { to: "/parent/feedback", label: "Feedback" },
    ],
  },
  payments: {
    label: "Payments",
    tabs: [
      { to: "/parent/invoices", label: "Invoices" },
      { to: "/parent/receipts", label: "Receipts" },
      { to: "/parent/statement", label: "Statement" },
      { to: "/parent/family", label: "Packages", packagesOnly: true },
    ],
  },
  account: {
    label: "Account",
    tabs: [
      { to: "/parent/account", label: "My account" },
      { to: "/parent/refer", label: "Refer & earn" },
    ],
  },
};

const startsWithAny = (pathname, paths) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

// Which place an address belongs to.
export function parentPlaceOf(pathname) {
  if (pathname === "/parent" || pathname === "/parent/") return "home";
  if (pathname.startsWith("/parent/children/")) return "children";
  if (pathname.startsWith("/parent/timetable")) return "calendar";
  if (pathname.startsWith("/parent/announcements")) return "announcements";
  if (startsWithAny(pathname, ["/parent/bookings", "/parent/mentor-checkins", "/parent/mentors", "/parent/credits", "/parent/feedback"])) return "mentors";
  if (startsWithAny(pathname, ["/parent/invoices", "/parent/receipts", "/parent/statement", "/parent/family"])) return "payments";
  if (startsWithAny(pathname, ["/parent/account", "/parent/refer"])) return "account";
  return "home";
}

export const PARENT_PLACES = [
  { key: "home", label: "Home", to: "/parent", icon: FiHome },
  { key: "calendar", label: "Calendar", to: "/parent/timetable", icon: FiCalendar },
  { key: "mentors", label: "Mentors", to: "/parent/bookings", icon: FiLifeBuoy },
  { key: "payments", label: "Payments", to: "/parent/invoices", icon: FiCreditCard },
  { key: "announcements", label: "Announcements", to: "/parent/announcements", icon: FiBell },
  { key: "account", label: "Account", to: "/parent/account", icon: FiUser },
];

// The top bar's title for a parent page: the child's name on their pages, the place elsewhere,
// and the page itself where it's one thing (an invoice, a booking).
export function parentTitleOf(pathname, children = []) {
  const child = pathname.match(/^\/parent\/children\/([^/]+)/);
  if (child) {
    const c = children.find((x) => x.id === child[1]);
    const name = c ? childLabel(children, c) : "Your child";
    if (pathname.endsWith("/connect")) return `${name} · Connect`;
    if (pathname.endsWith("/login")) return `${name} · Their login`;
    return name;
  }
  if (/^\/parent\/bookings\/new$/.test(pathname)) return "Book a mentor";
  if (/^\/parent\/bookings\/[^/]+$/.test(pathname)) return "Mentor session";
  if (/^\/parent\/mentor-checkins\/meetings\//.test(pathname)) return "Mentor check-in";
  if (/^\/parent\/mentors\/[^/]+$/.test(pathname)) return "Mentor profile";
  if (/^\/parent\/invoices\/[^/]+$/.test(pathname)) return "Invoice";
  if (/^\/parent\/receipts\/.+/.test(pathname)) return "Receipt";
  const place = parentPlaceOf(pathname);
  if (place === "home") return "Home";
  return PARENT_PLACES.find((p) => p.key === place)?.label || "Home";
}

// What waits for the parent about one child: work past its due date, a placement test not taken,
// no login of their own yet.
export const childToDoCount = (c) => (c.work?.overdueCount || 0) + (c.diagnosticsWaiting?.length || 0) + (c.hasOwnLogin ? 0 : 1);
