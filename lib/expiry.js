// Expiry countdown helpers — Feature 4 (Expiry Date Countdown).
// `expiry` may be a Firestore Timestamp, a Date, or a date string; callers
// pass it through tsToDate() first where needed (see lib/format.js).

export function daysUntil(date) {
  if (!date) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return Math.round((d - today) / 86400000);
}

// "expired" | "urgent" (0-2 days) | "soon" (3-7 days) | "ok" (8+ days) | null (no expiry set)
export function expiryUrgency(daysLeft) {
  if (daysLeft === null || daysLeft === undefined) return null;
  if (daysLeft < 0) return "expired";
  if (daysLeft <= 2) return "urgent";
  if (daysLeft <= 7) return "soon";
  return "ok";
}

// "9 Aug" or "9 Aug (4 days)" / "Expires today" / "Expired 2 days ago"
export function expiryLabel(date, daysLeft) {
  const d = new Date(date);
  const dm = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  if (daysLeft === null || daysLeft === undefined) return dm;
  if (daysLeft < 0) return `${dm} (expired ${Math.abs(daysLeft)}d ago)`;
  if (daysLeft === 0) return `${dm} (today)`;
  if (daysLeft === 1) return `${dm} (tomorrow)`;
  return `${dm} (${daysLeft}d)`;
}
