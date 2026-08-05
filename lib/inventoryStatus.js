import { daysUntil, expiryUrgency } from "@/lib/expiry";

// Stock-only status (ignores expiry) — still used where just the
// stock/reorder relationship matters (e.g. bulk-adjust previews).
//   critical — out of stock, negative, or at/below half the reorder point
//   warning  — at or below the reorder point
//   healthy  — comfortably above the reorder point
export function stockStatus(stock, reorderPoint) {
  const s = Number(stock) || 0;
  const r = reorderPoint != null && reorderPoint !== "" ? Number(reorderPoint) : null;
  if (s <= 0) return "critical";
  if (r != null && r > 0) {
    if (s <= r * 0.5) return "critical";
    if (s <= r) return "warning";
  }
  return "healthy";
}

// Combined status used everywhere in the UI — folds in expiry per Feature 4's
// priority order: Critical > Below Reorder Point > Expiring Soon > Healthy.
export function combinedStatus(stock, reorderPoint, expiryDate) {
  const base = stockStatus(stock, reorderPoint);
  if (base !== "healthy") return base;
  const urgency = expiryDate ? expiryUrgency(daysUntil(expiryDate)) : null;
  if (urgency === "expired" || urgency === "urgent" || urgency === "soon") return "expiring";
  return "healthy";
}

// New terminology (see INVENTORY_GRID_AND_LIST_VIEW_REQUIREMENTS.md
// "Data Structure & Terminology"): Low Stock -> Below Reorder Point.
export const STATUS_LABEL = {
  critical: "🔴 Critical",
  warning: "🟠 Below Reorder Point",
  expiring: "🟡 Expiring Soon",
  healthy: "🟢 Healthy",
};

export const STATUS_ORDER = { critical: 0, warning: 1, expiring: 2, healthy: 3 };

// Status filter dropdown options (Feature 2 adds "Starred" as its own entry
// alongside these, handled separately in InventoryPanel since it isn't a
// stock/expiry status).
export const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "critical", label: "🔴 Critical" },
  { value: "warning", label: "🟠 Below Reorder Point" },
  { value: "expiring", label: "🟡 Expiring Soon" },
  { value: "healthy", label: "🟢 Healthy" },
];
