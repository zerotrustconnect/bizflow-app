// Search Enhancements — Feature 6. Supports free-text plus
// "key:value" tokens (status:, stock:, expires:, category:) combined with
// AND logic, e.g. "status:critical expires:<7".
import { daysUntil } from "@/lib/expiry";

const STATUS_ALIASES = { low: "warning", "below-reorder": "warning" };

export function parseSearchQuery(raw) {
  const filters = { text: "", status: null, stock: null, expires: null, category: null };
  const tokens = String(raw || "").match(/("[^"]*"|\S+)/g) || [];
  for (const token of tokens) {
    const m = token.match(/^(status|stock|expires|category):(.+)$/i);
    if (m) {
      filters[m[1].toLowerCase()] = m[2].replace(/^"|"$/g, "").trim();
    } else {
      filters.text += (filters.text ? " " : "") + token;
    }
  }
  return filters;
}

// "true" once at least one key:value token was recognised — lets the UI show
// "Showing X of Y items" vs. a plain text-only search hint.
export function hasStructuredFilters(filters) {
  return !!(filters.status || filters.stock || filters.expires || filters.category);
}

function parseComparison(raw) {
  const m = String(raw).match(/^(<=|>=|<|>)?\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  return { op: m[1] || "=", value: Number(m[2]) };
}

function compare(actual, cmp) {
  if (!cmp) return true;
  switch (cmp.op) {
    case "<": return actual < cmp.value;
    case "<=": return actual <= cmp.value;
    case ">": return actual > cmp.value;
    case ">=": return actual >= cmp.value;
    default: return actual === cmp.value;
  }
}

// `status` is the already-computed combinedStatus() for the item;
// `expiryDate` is a JS Date (or null) for the item's next expiry.
export function matchesQuery(item, filters, status, expiryDate) {
  if (filters.text) {
    const hay = (item.name + " " + (item.category || "")).toLowerCase();
    if (!hay.includes(filters.text.toLowerCase())) return false;
  }

  if (filters.status) {
    const want = filters.status.toLowerCase();
    const normalized = STATUS_ALIASES[want] || want;
    if (status !== normalized) return false;
  }

  if (filters.category) {
    if ((item.category || "").toLowerCase() !== filters.category.toLowerCase()) return false;
  }

  if (filters.stock) {
    const raw = filters.stock.toLowerCase();
    const s = Number(item.stock) || 0;
    if (raw === "empty") {
      if (s !== 0) return false;
    } else if (!compare(s, parseComparison(raw))) {
      return false;
    }
  }

  if (filters.expires) {
    const raw = filters.expires.toLowerCase();
    const daysLeft = expiryDate ? daysUntil(expiryDate) : null;
    if (daysLeft === null) return false; // items with no expiry never match an expires: filter
    if (raw === "today") {
      if (daysLeft !== 0) return false;
    } else if (raw === "tomorrow") {
      if (daysLeft !== 1) return false;
    } else if (raw === "expired") {
      if (daysLeft >= 0) return false;
    } else {
      const cmp = parseComparison(raw);
      if (cmp) {
        if (!compare(daysLeft, cmp)) return false;
      } else {
        const target = new Date(raw);
        if (isNaN(target.getTime())) return false; // unparseable — no match rather than a crash
        const sameDay =
          target.getFullYear() === expiryDate.getFullYear() &&
          target.getMonth() === expiryDate.getMonth() &&
          target.getDate() === expiryDate.getDate();
        if (!sameDay) return false;
      }
    }
  }

  return true;
}
