// Confirmation feedback shown after a sale is recorded. Two tiers:
//
//  - saleSuccessMessage(): a short line + emoji for the everyday toast —
//    first sale of the day, every 5th/10th sale, an end-of-day framing
//    after 8pm, or a normal sale (a few rotating variants).
//  - crossedThousandMilestone(): whether this sale just pushed today's
//    running total past a new ₹1,000 mark (₹1,000, ₹2,000, ₹3,000…) — that
//    gets the bigger, celebratory modal treatment instead of the toast.

const EVERYDAY_MESSAGES = [
  { message: "Nice work! This sale is safely recorded.", emoji: "✅" },
  { message: "Got it — sale recorded.", emoji: "✅" },
  { message: "Sale recorded. Keep it up.", emoji: "💪" },
];

/**
 * @param {Object} p
 * @param {number} p.count - sales recorded today, including this one.
 * @param {Date} [p.now] - used only to frame the end-of-day message.
 */
export function saleSuccessMessage({ count, now = new Date() }) {
  if (count <= 1) {
    return { message: "Great start! Your first sale for today is recorded.", emoji: "🌅" };
  }
  if (count % 10 === 0) {
    return { message: `Good going! ${count} sales recorded today.`, emoji: "🎯" };
  }
  if (count % 5 === 0) {
    return { message: `Nice work! You've recorded ${count} sales today.`, emoji: "👏" };
  }
  if (now.getHours() >= 20) {
    return { message: "Well done! Your sales are recorded and ready for today's review.", emoji: "🌙" };
  }
  return EVERYDAY_MESSAGES[count % EVERYDAY_MESSAGES.length];
}

/**
 * Returns the milestone amount (1000, 2000, 3000, …) the moment this sale's
 * total pushes today's running total past it, or null if no new ₹1,000
 * mark was crossed. If one sale jumps past more than one mark at once, the
 * highest mark reached is returned.
 * @param {Object} p
 * @param {number} p.previousTotal - today's running total before this sale.
 * @param {number} p.totalToday - today's running total including this sale.
 */
export function crossedThousandMilestone({ previousTotal, totalToday }) {
  const prevMark = Math.floor(previousTotal / 1000);
  const newMark = Math.floor(totalToday / 1000);
  if (newMark > prevMark && newMark >= 1) {
    return newMark * 1000;
  }
  return null;
}
