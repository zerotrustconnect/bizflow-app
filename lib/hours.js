// Shared business-hours helpers — used by the My Shop editor/display and
// the public Menu page header, so both read the shops/{id}.hours field the
// same way.

export function to12h(t) {
  if (!t) return "";
  const [hStr, m] = t.split(":");
  let h = Number(hStr);
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${String(h).padStart(2, "0")}:${m} ${ampm}`;
}

export function todayKey() {
  return ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date().getDay()];
}

// Returns { open: boolean, label } describing today's hours.
// `now` is injectable (defaults to the real current time) so callers —
// including tests — can check specific/boundary times deterministically.
export function openNowInfo(hours, now = new Date()) {
  const h = hours || {};
  const dayKey = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][now.getDay()];
  const today = h[dayKey];
  if (!today || today.closed || !today.open || !today.close) {
    return { open: false, label: "Closed today" };
  }
  const mins = now.getHours() * 60 + now.getMinutes();
  const [oh, om] = today.open.split(":").map(Number);
  const [ch, cm] = today.close.split(":").map(Number);
  const openMins = oh * 60 + om;
  const closeMins = ch * 60 + cm;
  // Opening minute counts as open; closing minute counts as closed (a shop
  // that closes at 22:00 is closed AT 22:00, not still open that instant).
  const isOpen = mins >= openMins && mins < closeMins;
  return { open: isOpen, label: `${isOpen ? "Open Now" : "Closed"} (${to12h(today.open)} – ${to12h(today.close)})` };
}

// Display-ready version of openNowInfo for the My Shop status indicator —
// same open/closed calculation, plus the emoji/color the UI needs so that
// logic lives in one tested place instead of being re-derived in a component.
export function shopStatusDisplay(hours, now = new Date()) {
  const { open, label } = openNowInfo(hours, now);
  return {
    open,
    label,
    indicator: open ? "🟢" : "🔴",
    color: open ? "#27ae60" : "#e74c3c",
  };
}
