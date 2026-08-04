// Warm, simple confirmation messages shown after a sale is recorded.
// Rotated by daily milestones (how many sales so far, the running total,
// time of day) instead of a single static "Saved!" line — kept low-key on
// purpose: short sentences, no emoji, nothing that gets in the way of the
// next sale.

// Running-total milestones (₹). Each is shown once, the moment a sale
// pushes today's total past that mark.
const AMOUNT_MILESTONES = [1000, 2500, 5000, 10000, 25000, 50000, 100000];

// Everyday sales rotate through a few short variants so the message
// doesn't feel identical every single time.
const EVERYDAY_MESSAGES = [
  "Nice work! This sale is safely recorded.",
  "Got it — sale recorded.",
  "Sale recorded. Keep it up.",
];

function formatInr(n) {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}

/**
 * @param {Object} p
 * @param {number} p.count - sales recorded today, including this one.
 * @param {number} p.totalToday - today's running sales total, including this one.
 * @param {number} p.previousTotal - today's running total before this sale
 *   (used to detect a milestone being crossed just now, not re-shown later).
 * @param {Date} [p.now] - used only to frame the end-of-day message.
 */
export function saleSuccessMessage({ count, totalToday, previousTotal, now = new Date() }) {
  if (count <= 1) {
    return "Great start! Your first sale for today is recorded.";
  }

  if (count % 10 === 0) {
    return `Good going! ${count} sales recorded today.`;
  }
  if (count % 5 === 0) {
    return `Nice work! You've recorded ${count} sales today.`;
  }

  const crossed = AMOUNT_MILESTONES.find((m) => previousTotal < m && totalToday >= m);
  if (crossed) {
    return `Excellent! Today's recorded sales have crossed ${formatInr(crossed)}.`;
  }

  if (now.getHours() >= 20) {
    return "Well done! Your sales are recorded and ready for today's review.";
  }

  return EVERYDAY_MESSAGES[count % EVERYDAY_MESSAGES.length];
}
