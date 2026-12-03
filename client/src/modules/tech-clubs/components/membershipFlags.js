// What needs someone's attention in a club membership: chips on the list rows and the
// "Needs attention" filters above the list (Home Learning's householdFlags, for clubs).

// A child still in the membership with no class at the club yet.
export const isUnplaced = (child) => child.status === "active" && !child.classId;

export const FLAGS = [
  { key: "payment", label: "Awaiting payment", short: "Awaiting payment", test: (m) => m.source === "website" && m.status === "pending" },
  { key: "place", label: "Children to place", one: "Child to place", short: "To place", count: (m) => (m.status === "cancelled" ? 0 : (m.children || []).filter(isUnplaced).length) },
  { key: "overdue", label: "Overdue", short: "Overdue", test: (m) => !!m.billing?.overdue },
];

// How many of each thing this membership has (0 = nothing to do).
export function membershipFlags(membership) {
  const out = {};
  for (const flag of FLAGS) out[flag.key] = flag.count ? flag.count(membership) : flag.test(membership) ? 1 : 0;
  return out;
}

export const FLAG_TONES = {
  payment: { color: "#1D4ED8", background: "#EFF6FF" },
  place: { color: "#B45309", background: "#FFFBEB" },
  overdue: { color: "#B91C1C", background: "#FEF2F2" },
};
