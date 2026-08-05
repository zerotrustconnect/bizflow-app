// Stock alert status for inventory cards.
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

export const STATUS_LABEL = {
  critical: "🔴 Critical",
  warning: "⚠️ Low stock",
  healthy: "✅ Healthy",
};

export const STATUS_ORDER = { critical: 0, warning: 1, healthy: 2 };
