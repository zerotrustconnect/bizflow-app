// Straight-line depreciation helpers for CapEx assets.
// An asset's value is written down evenly, month by month, from its
// purchase cost to ₹0 over its useful life — the standard small-business
// approach (no salvage value, no accelerated schedules).

export function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

// Whole months between two dates (purchase date -> now), floor rounded,
// never negative.
export function monthsBetween(from, to) {
  if (!from || !to) return 0;
  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (to.getDate() < from.getDate()) months -= 1;
  return Math.max(0, months);
}

// Returns the full depreciation picture for one asset as of `now`.
export function assetDepreciation(asset, now = new Date()) {
  const cost = Number(asset.cost) || 0;
  const usefulLifeYears = Number(asset.usefulLifeYears) || 1;
  const usefulMonths = Math.max(1, Math.round(usefulLifeYears * 12));
  const monthlyDep = cost / usefulMonths;
  const purchaseDate = toDate(asset.purchaseDate) || now;
  const elapsedMonths = Math.min(monthsBetween(purchaseDate, now), usefulMonths);
  const accumulatedDep = monthlyDep * elapsedMonths;
  const currentValue = Math.max(cost - accumulatedDep, 0);
  const fullyDepreciated = elapsedMonths >= usefulMonths;
  return { cost, usefulLifeYears, usefulMonths, monthlyDep, elapsedMonths, accumulatedDep, currentValue, fullyDepreciated };
}

// Sums monthly depreciation + current book value across a list of assets.
export function portfolioDepreciation(assets, now = new Date()) {
  let totalCost = 0, totalMonthlyDep = 0, totalCurrentValue = 0;
  for (const a of assets) {
    const d = assetDepreciation(a, now);
    totalCost += d.cost;
    totalMonthlyDep += d.monthlyDep;
    totalCurrentValue += d.currentValue;
  }
  return { totalCost, totalMonthlyDep, totalCurrentValue, count: assets.length };
}
