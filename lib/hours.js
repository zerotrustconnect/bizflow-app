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
export function openNowInfo(hours) {
  const h = hours || {};
  const today = h[todayKey()];
  if (!today || today.closed || !today.open || !today.close) {
    return { open: false, label: "Closed today" };
  }
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const [oh, om] = today.open.split(":").map(Number);
  const [ch, cm] = today.close.split(":").map(Number);
  const openMins = oh * 60 + om;
  const closeMins = ch * 60 + cm;
  const isOpen = mins >= openMins && mins < closeMins;
  return { open: isOpen, label: `${isOpen ? "Open Now" : "Closed"} (${to12h(today.open)} – ${to12h(today.close)})` };
}
