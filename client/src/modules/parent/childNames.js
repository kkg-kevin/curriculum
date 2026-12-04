// What to call each child in the parent portal so two children are never shown the same way.
// A first name on its own when it's the only one; "Mwai K." when another child shares the first
// name; then the hub ("Mwai K. · Thika"), or a number ("Grace W. (2)") when even that is the same.
const initialOf = (s) => (s || "").trim().charAt(0).toUpperCase();
const firstOf = (c) => (c?.firstName || "").trim() || "Child";
const shortOf = (c) => `${firstOf(c)}${initialOf(c?.lastName) ? ` ${initialOf(c.lastName)}.` : ""}`;
const hubOf = (c) => c?.hubs?.[0]?.name || "";

export function childLabels(children = []) {
  const labels = new Map();
  const count = (list, fn) => list.reduce((m, c) => m.set(fn(c), (m.get(fn(c)) || 0) + 1), new Map());
  const firsts = count(children, (c) => firstOf(c).toLowerCase());
  const shorts = count(children, (c) => shortOf(c).toLowerCase());
  const withHub = (c) => `${shortOf(c)}${hubOf(c) ? ` · ${hubOf(c)}` : ""}`;
  const hubbed = count(children, (c) => withHub(c).toLowerCase());
  const seen = new Map();
  children.forEach((c) => {
    let label = firstOf(c);
    if (firsts.get(label.toLowerCase()) > 1) label = shortOf(c);
    if (shorts.get(shortOf(c).toLowerCase()) > 1) label = withHub(c);
    // Same name at the same hub: the hub says nothing, so a number instead ("Grace W. (2)").
    if (hubbed.get(withHub(c).toLowerCase()) > 1 && shorts.get(shortOf(c).toLowerCase()) > 1) {
      const key = withHub(c).toLowerCase();
      seen.set(key, (seen.get(key) || 0) + 1);
      label = `${shortOf(c)} (${seen.get(key)})`;
    }
    labels.set(c.id, label);
  });
  return labels;
}

// One child's label among their brothers and sisters.
export const childLabel = (children, child) => (child ? childLabels(children).get(child.id) || firstOf(child) : "");

// "Grace and John", "Grace, John and Amani".
export const joinNames = (names) => (names.length <= 1 ? names[0] || "" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
