const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

export function inr(amount) {
  return inrFormatter.format(Number(amount) || 0);
}

export function tsToDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate();
  return new Date(ts);
}

// Returns [startDate, endDateExclusive|null] for a report period
export function rangeOf(period) {
  const now = new Date();
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = day(now);
  const monday = () => {
    const x = day(now);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  };
  switch (period) {
    case "today": return [today, null];
    case "week": return [monday(), null];
    case "lastWeek": {
      const m = monday();
      const s = new Date(m);
      s.setDate(s.getDate() - 7);
      return [s, m];
    }
    case "last3w": {
      const s = new Date(today);
      s.setDate(s.getDate() - 21);
      return [s, null];
    }
    case "month": return [new Date(now.getFullYear(), now.getMonth(), 1), null];
    case "2m": return [new Date(now.getFullYear(), now.getMonth() - 1, 1), null];
    case "3m": return [new Date(now.getFullYear(), now.getMonth() - 2, 1), null];
    case "6m": return [new Date(now.getFullYear(), now.getMonth() - 5, 1), null];
    case "thisYear": return [new Date(now.getFullYear(), 0, 1), null];
    case "lastYear": return [new Date(now.getFullYear() - 1, 0, 1), new Date(now.getFullYear(), 0, 1)];
    default: return [new Date(0), null]; // all time
  }
}
