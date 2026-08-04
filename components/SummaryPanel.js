"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, doc, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, rangeOf, tsToDate } from "@/lib/format";
import { matchShop, CATEGORY_OPTIONS, PURCHASE_CATEGORIES, EXPENSE_CATEGORIES, mergeCats, normalizePayMethod } from "@/lib/constants";
import SearchableSelect from "@/components/SearchableSelect";

const PERIODS = [
  ["today", "Today"],
  ["week", "This week"],
  ["lastWeek", "Last week"],
  ["last3w", "Last 3 weeks"],
  ["month", "This month"],
  ["2m", "Last 2 months"],
  ["3m", "Last 3 months"],
  ["6m", "Last 6 months"],
  ["thisYear", "This year"],
  ["lastYear", "Last year"],
  ["all", "All time"],
  ["custom", "Custom range…"],
];

const CHART_SPANS = [
  [7, "7 days"],
  [14, "14 days"],
  [30, "30 days"],
];

function greetingWord() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function shortInr(n) {
  const v = Number(n) || 0;
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs >= 100000) return sign + "₹" + (abs / 100000).toFixed(abs % 100000 === 0 ? 0 : 1) + "L";
  if (abs >= 1000) return sign + "₹" + (abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1) + "K";
  return sign + "₹" + Math.round(abs);
}

function fmtTime(d) {
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}
function fmtDayLabel(d) {
  return d.toLocaleDateString("en-IN", { weekday: "short" });
}
function fmtDateLabel(d) {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function SalesTrendChart({ data }) {
  const width = 700, height = 250;
  const padTop = 26, padBottom = 40, padLeft = 46, padRight = 16;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const rawMax = Math.max(0, ...data.map((d) => d.total));
  const niceMax = rawMax === 0 ? 100 : Math.ceil(rawMax / Math.pow(10, Math.floor(Math.log10(rawMax)))) * Math.pow(10, Math.floor(Math.log10(rawMax)));
  const max = niceMax || 1;
  const n = data.length;
  const stepX = n > 1 ? innerW / (n - 1) : 0;

  const points = data.map((d, i) => ({
    ...d,
    x: padLeft + i * stepX,
    y: padTop + (1 - d.total / max) * innerH,
  }));

  const linePath = points.map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
  const areaPath = linePath + ` L${points[points.length - 1]?.x.toFixed(1)},${padTop + innerH} L${points[0]?.x.toFixed(1)},${padTop + innerH} Z`;

  const showValueLabels = n <= 10;
  const labelEvery = n <= 10 ? 1 : n <= 16 ? 2 : 5;

  const gridSteps = [0, 0.25, 0.5, 0.75, 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Sales trend over the selected period">
      {gridSteps.map((g) => {
        const y = padTop + (1 - g) * innerH;
        return (
          <g key={g}>
            <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#eef1f5" strokeWidth="1" />
            <text x={padLeft - 10} y={y + 4} fontSize="10.5" textAnchor="end" fill="#94a3b8">
              {shortInr(max * g)}
            </text>
          </g>
        );
      })}

      {areaPath && <path d={areaPath} fill="url(#dashAreaFill)" opacity="0.5" />}
      {linePath && <path d={linePath} fill="none" stroke="#0f766e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}

      {points.map((p, i) => (
        <g key={i}>
          <circle cx={p.x} cy={p.y} r="3.5" fill="#fff" stroke="#0f766e" strokeWidth="2">
            <title>{fmtDayLabel(p.date)} {fmtDateLabel(p.date)}: {inr(p.total)}</title>
          </circle>
          {showValueLabels && p.total > 0 && (
            <text x={p.x} y={p.y - 10} fontSize="10.5" fontWeight="700" textAnchor="middle" fill="#334155">
              {shortInr(p.total)}
            </text>
          )}
          {i % labelEvery === 0 && (
            <text x={p.x} y={height - 20} fontSize="10.5" textAnchor="middle" fill="#64748b">
              {n <= 10 ? fmtDayLabel(p.date) : fmtDateLabel(p.date)}
            </text>
          )}
          {i % labelEvery === 0 && n <= 10 && (
            <text x={p.x} y={height - 8} fontSize="10" textAnchor="middle" fill="#94a3b8">
              {fmtDateLabel(p.date)}
            </text>
          )}
        </g>
      ))}

      <defs>
        <linearGradient id="dashAreaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0f766e" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#0f766e" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export default function SummaryPanel({
  shops = [], defaultShopId, settings = {},
  onNewSale, onViewMenu, onViewHistory, onViewInventory,
}) {
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [inventory, setInventory] = useState([]);

  const [period, setPeriod] = useState("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cat, setCat] = useState("all");
  const [itemName, setItemName] = useState("all");
  const [expCat, setExpCat] = useState("all");
  const [purchCat, setPurchCat] = useState("all");
  const [shopFilter, setShopFilter] = useState("all");
  const [chartDays, setChartDays] = useState(7);
  const [includeExpensesInProfit, setIncludeExpensesInProfit] = useState(false);
  const [greeting, setGreeting] = useState(greetingWord());

  // Keep the greeting current if the tab is left open across a morning →
  // afternoon → evening boundary, not just fresh on mount.
  useEffect(() => {
    const t = setInterval(() => setGreeting(greetingWord()), 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const u1 = onSnapshot(collection(db, "sales"), (snap) =>
      setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "expenses"), (snap) =>
      setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(collection(db, "menuItems"), (snap) =>
      setMenuItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u4 = onSnapshot(collection(db, "inventory"), (snap) =>
      setInventory(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setInventory([])
    );
    return () => { u1(); u2(); u3(); u4(); };
  }, []);

  // Bestseller sync: compute the top 5 selling items (by qty, trailing 30 days)
  // per shop and flag them on the public menuItems docs so the Menu page and
  // POS page can show a badge without needing access to the sales collection.
  useEffect(() => {
    if (!menuItems.length || !sales.length) return;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);

    const qtyByItem = {};
    for (const s of sales) {
      const d = tsToDate(s.createdAt);
      if (!d || d < cutoff) continue;
      for (const it of s.items || []) {
        if (!it.itemId) continue;
        qtyByItem[it.itemId] = (qtyByItem[it.itemId] || 0) + (it.qty || 0);
      }
    }

    // Rank within each shop separately so every shop gets its own bestsellers.
    const byShop = {};
    for (const mi of menuItems) {
      const key = mi.shopId || "_default";
      const qty = qtyByItem[mi.id] || 0;
      if (qty > 0) (byShop[key] ||= []).push([mi.id, qty]);
    }
    const bestsellerIds = new Set();
    for (const key of Object.keys(byShop)) {
      byShop[key].sort((a, b) => b[1] - a[1]);
      for (const [id] of byShop[key].slice(0, 5)) bestsellerIds.add(id);
    }

    const toUpdate = menuItems.filter(
      (mi) => Boolean(mi.bestseller) !== bestsellerIds.has(mi.id)
    );
    if (toUpdate.length === 0) return;

    (async () => {
      try {
        const batch = writeBatch(db);
        for (const mi of toUpdate) {
          batch.update(doc(db, "menuItems", mi.id), { bestseller: bestsellerIds.has(mi.id) });
        }
        await batch.commit();
      } catch {
        // Background sync only — safe to skip a cycle if it fails.
      }
    })();
  }, [menuItems, sales]);

  const menuMap = useMemo(() => {
    const m = {};
    for (const mi of menuItems) m[mi.id] = mi;
    return m;
  }, [menuItems]);

  const imageByName = useMemo(() => {
    const m = {};
    for (const mi of menuItems) if (mi.image) m[mi.name] = mi.image;
    return m;
  }, [menuItems]);

  const enrich = (it) => ({
    ...it,
    category: it.category || menuMap[it.itemId]?.category || "Other",
  });

  const matches = useMemo(
    () => (it) => (cat === "all" || it.category === cat) && (itemName === "all" || it.name === itemName),
    [cat, itemName]
  );

  // Filter options mirror each tab's dropdown lists (plus any older values still in the data)
  const { catOptions, itemOptions, expCatOptions, purchCatOptions } = useMemo(() => {
    const cats = new Set(mergeCats(CATEGORY_OPTIONS, settings.menuCategories));
    const pcats = new Set(mergeCats(PURCHASE_CATEGORIES, settings.purchaseCategories));
    const ecats = new Set(mergeCats(EXPENSE_CATEGORIES, settings.expenseCategories));
    const names = new Set();
    for (const mi of menuItems) {
      names.add(mi.name); // Category list = exactly the Menu Items dropdown, no extras
    }
    for (const s of sales) for (const it of s.items || []) names.add(it.name);
    for (const x of expenses) {
      if (x.qty) pcats.add(x.category || "Other");
      else ecats.add(x.category || "Other");
    }
    const srt = (set) => [...set].sort((a, b) => a.localeCompare(b));
    return {
      catOptions: srt(cats),
      itemOptions: srt(names),
      expCatOptions: srt(ecats),
      purchCatOptions: srt(pcats),
    };
  }, [menuItems, sales, expenses, settings]);

  const effShop = shopFilter === "all" ? null : shopFilter;

  function buildReport(start, end) {
    const inRange = (ts) => {
      const d = tsToDate(ts);
      return d && d >= start && (!end || d < end);
    };

    let totalSales = 0, cash = 0, upi = 0, card = 0, orders = 0;
    const itemMap = {}, catSales = {};

    for (const s of sales.filter((x) => inRange(x.createdAt) && matchShop(x.shopId, effShop, defaultShopId))) {
      const its = (s.items || []).map(enrich).filter(matches);
      if (its.length === 0) continue;
      const lineTotal = its.reduce((sum, it) => sum + it.price * it.qty, 0);
      orders++;
      totalSales += lineTotal;
      const pm = normalizePayMethod(s.paymentMethod);
      if (pm === "UPI") upi += lineTotal;
      else if (pm === "Card") card += lineTotal;
      else cash += lineTotal;
      for (const it of its) {
        const key = it.name + (it.variant ? " · " + it.variant : "");
        if (!itemMap[key]) itemMap[key] = { qty: 0, revenue: 0, category: it.category, name: it.name };
        itemMap[key].qty += it.qty;
        itemMap[key].revenue += it.price * it.qty;
        itemMap[key].category = it.category;
        catSales[it.category] = (catSales[it.category] || 0) + it.price * it.qty;
      }
    }

    const expInRange = expenses.filter(
      (x) => inRange(x.date || x.createdAt) && matchShop(x.shopId, effShop, defaultShopId)
    );
    const purchases = expInRange.filter((x) => x.qty);
    const others = expInRange.filter((x) => !x.qty);

    const purchTotal = purchases
      .filter((x) => purchCat === "all" || (x.category || "Other") === purchCat)
      .reduce((sum, x) => sum + (x.amount || 0), 0);
    const otherTotal = others
      .filter((x) => expCat === "all" || (x.category || "Other") === expCat)
      .reduce((sum, x) => sum + (x.amount || 0), 0);

    const byCat = (list) => {
      const m = {};
      for (const x of list) m[x.category || "Other"] = (m[x.category || "Other"] || 0) + (x.amount || 0);
      return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 5);
    };

    return {
      totalSales, cash, upi, card, orders,
      purchTotal, otherTotal,
      totalExpenses: purchTotal + otherTotal,
      topItems: Object.entries(itemMap).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10),
      catSales: Object.entries(catSales).sort((a, b) => b[1] - a[1]).slice(0, 5),
      purchByCat: byCat(purchases),
      expByCat: byCat(others),
    };
  }

  const report = useMemo(() => {
    let start, end;
    if (period === "custom") {
      start = from ? new Date(from + "T00:00:00") : new Date(0);
      if (to) {
        end = new Date(to + "T00:00:00");
        end.setDate(end.getDate() + 1);
      } else end = null;
    } else {
      [start, end] = rangeOf(period);
    }
    return buildReport(start, end);
  }, [sales, expenses, period, from, to, cat, itemName, expCat, purchCat, shopFilter, defaultShopId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Net profit = Sales − (Purchases + Expenses) when the toggle is on,
  // or just Sales − Purchases when it's off (Expenses excluded).
  const profitOf = (r) => r.totalSales - (includeExpensesInProfit ? r.totalExpenses : r.purchTotal);
  const profit = profitOf(report);
  const filtersActive = cat !== "all" || itemName !== "all" || expCat !== "all" || purchCat !== "all";

  const yesterdayDelta = useMemo(() => {
    if (period !== "today") return null;
    const [start] = rangeOf("today");
    const yStart = new Date(start);
    yStart.setDate(yStart.getDate() - 1);
    const y = buildReport(yStart, start);
    return profit - profitOf(y);
  }, [period, profit, includeExpensesInProfit, sales, expenses, cat, itemName, expCat, purchCat, shopFilter, defaultShopId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Sales trend chart: trailing N days, independent of the Period filter ----
  const chartData = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const buckets = [];
    for (let i = chartDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      buckets.push({ date: d, total: 0 });
    }
    const startDate = buckets[0].date;
    for (const s of sales) {
      if (!matchShop(s.shopId, effShop, defaultShopId)) continue;
      const d = tsToDate(s.createdAt);
      if (!d || d < startDate) continue;
      const dayIdx = Math.floor((d - startDate) / 86400000);
      if (dayIdx < 0 || dayIdx >= chartDays) continue;
      const its = (s.items || []).map(enrich).filter(matches);
      const lineTotal = its.reduce((sum, it) => sum + it.price * it.qty, 0);
      buckets[dayIdx].total += lineTotal;
    }
    return buckets;
  }, [sales, effShop, defaultShopId, chartDays, matches]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Action needed: low stock + expenses outpacing sales ----
  const lowStockItems = useMemo(
    () =>
      inventory.filter(
        (i) => matchShop(i.shopId, effShop, defaultShopId) && i.lowThreshold != null && Number(i.stock) <= Number(i.lowThreshold)
      ),
    [inventory, effShop, defaultShopId]
  );

  const alerts = useMemo(() => {
    const list = [];
    for (const i of lowStockItems) {
      list.push({
        key: "low-" + i.id,
        icon: "📦",
        tone: "warn",
        title: `${i.name} is running low`,
        sub: `Only ${Math.round(Number(i.stock) * 100) / 100} ${i.unit || ""} left`,
      });
    }
    const deficit = -profit;
    if (deficit > 0) {
      list.push({
        key: "deficit",
        icon: "📉",
        tone: "bad",
        title: includeExpensesInProfit ? "Expenses higher than sales" : "Purchases higher than sales",
        sub: `${includeExpensesInProfit ? "Purchases + expenses" : "Purchases"} exceed sales for the selected period by ${inr(deficit)}`,
      });
    }
    return list;
  }, [lowStockItems, profit, includeExpensesInProfit]);

  const visibleAlerts = alerts.slice(0, 4);
  const moreAlertsCount = alerts.length - visibleAlerts.length;

  // ---- Recent activity: most recent sales + expenses, merged ----
  const activity = useMemo(() => {
    const saleEvents = sales
      .filter((s) => matchShop(s.shopId, effShop, defaultShopId))
      .map((s) => {
        const its = s.items || [];
        const summary = its.slice(0, 2).map((it) => it.name + (it.qty > 1 ? ` x${it.qty}` : "")).join(", ") + (its.length > 2 ? "…" : "");
        return {
          type: "sale",
          time: tsToDate(s.createdAt),
          title: "New sale · " + normalizePayMethod(s.paymentMethod),
          sub: summary || "—",
        };
      });
    const expenseEvents = expenses
      .filter((x) => matchShop(x.shopId, effShop, defaultShopId))
      .map((x) => ({
        type: x.qty ? "purchase" : "expense",
        time: tsToDate(x.date || x.createdAt),
        title: x.qty ? "Purchase added" : "Expense added",
        sub: x.description || x.category || "—",
      }));
    return [...saleEvents, ...expenseEvents]
      .filter((e) => e.time)
      .sort((a, b) => b.time - a.time)
      .slice(0, 10);
  }, [sales, expenses, effShop, defaultShopId]);

  return (
    <div className="dash">
      <div className="card dash-header">
        <div>
          <h1 className="dash-greeting">{greeting} 👋</h1>
          <p className="dash-sub">Here&rsquo;s what&rsquo;s happening at your shop today.</p>
        </div>
        <div className="dash-header-actions">
          {shops.length > 0 && (
            <SearchableSelect
              className="dash-select"
              value={shopFilter}
              options={[{ value: "all", label: "All shops" }, ...shops.map((sh) => ({ value: sh.id, label: sh.name }))]}
              onChange={setShopFilter}
            />
          )}
          <SearchableSelect
            className="dash-select"
            value={period}
            options={PERIODS.map(([id, label]) => ({ value: id, label }))}
            onChange={setPeriod}
          />
          {onNewSale && (
            <button type="button" className="btn dash-new-sale" onClick={onNewSale}>+ New sale</button>
          )}
        </div>
      </div>

      {period === "custom" && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="filter-bar">
            <div className="f">
              <label className="label">From</label>
              <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="f">
              <label className="label">To</label>
              <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
        </div>
      )}

      <details className="dash-more-filters">
        <summary>{filtersActive ? "Filters active — refine further ▾" : "More filters ▾"}</summary>
        <div className="card" style={{ marginTop: 10 }}>
          <div className="filter-bar">
            <div className="f">
              <label className="label">Category</label>
              <SearchableSelect
                value={cat}
                options={[{ value: "all", label: "All categories" }, ...catOptions.map((c) => ({ value: c, label: c }))]}
                onChange={setCat}
              />
            </div>
            <div className="f">
              <label className="label">Item</label>
              <SearchableSelect
                value={itemName}
                options={[{ value: "all", label: "All items" }, ...itemOptions.map((n) => ({ value: n, label: n }))]}
                onChange={setItemName}
              />
            </div>
            <div className="f">
              <label className="label">Purchase category</label>
              <SearchableSelect
                value={purchCat}
                options={[{ value: "all", label: "All purchases" }, ...purchCatOptions.map((c) => ({ value: c, label: c }))]}
                onChange={setPurchCat}
              />
            </div>
            <div className="f">
              <label className="label">Expense category</label>
              <SearchableSelect
                value={expCat}
                options={[{ value: "all", label: "All expenses" }, ...expCatOptions.map((c) => ({ value: c, label: c }))]}
                onChange={setExpCat}
              />
            </div>
            <div className="f f-wide">
              <label className="switch-row" style={{ padding: 0 }}>
                <input
                  type="checkbox"
                  checked={includeExpensesInProfit}
                  onChange={(e) => setIncludeExpensesInProfit(e.target.checked)}
                />
                <span>
                  <span style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: "nowrap" }}>Include expenses in Net profit</span>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2, whiteSpace: "nowrap" }}>
                    {includeExpensesInProfit
                      ? "Net profit = Sales − (Purchases + Expenses)"
                      : "Net profit = Sales − Purchases"}
                  </div>
                </span>
              </label>
            </div>
            {filtersActive && (
              <button
                type="button"
                className="btn-small"
                style={{ alignSelf: "flex-end", padding: "10px 14px" }}
                onClick={() => { setCat("all"); setItemName("all"); setExpCat("all"); setPurchCat("all"); }}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </details>

      <div className="dash-kpis dash-kpis-primary">
        <div className="card dash-kpi" style={{ "--accent": "#0f766e", "--accent-bg": "#f0fdfa" }}>
          <div className="dash-kpi-top">
            <div className="dash-kpi-label">Total sales</div>
            <div className="dash-kpi-icon">💰</div>
          </div>
          <div className="dash-kpi-value">{inr(report.totalSales)}</div>
          <div className="dash-kpi-sub">{report.orders} orders</div>
        </div>

        <div className="card dash-kpi" style={{ "--accent": profit >= 0 ? "#16a34a" : "#dc2626", "--accent-bg": profit >= 0 ? "#ecfdf5" : "#fef2f2" }}>
          <div className="dash-kpi-top">
            <div className="dash-kpi-label">Net profit</div>
            <div className="dash-kpi-icon">{profit >= 0 ? "📈" : "📉"}</div>
          </div>
          <div className="dash-kpi-value" style={{ color: profit >= 0 ? "var(--green)" : "var(--red)" }}>{inr(profit)}</div>
          {period === "today" && yesterdayDelta !== null ? (
            <div className={"dash-kpi-sub " + (yesterdayDelta >= 0 ? "up" : "down")}>
              vs yesterday {yesterdayDelta >= 0 ? "+" : ""}{inr(yesterdayDelta)}
            </div>
          ) : (
            <div className="dash-kpi-sub">
              {includeExpensesInProfit ? "Sales − (Purchases + Expenses)" : "Sales − Purchases"}{filtersActive ? " (filtered)" : ""}
            </div>
          )}
        </div>
      </div>

      <details className="dash-more-filters">
        <summary>View payment details ▾</summary>
        <div className="dash-kpis dash-kpis-sm" style={{ marginTop: 10 }}>
          <div className="card dash-kpi-sm" style={{ "--accent": "#16a34a", "--accent-bg": "#ecfdf5" }}>
            <div className="dash-kpi-top">
              <div className="dash-kpi-label">Cash</div>
              <div className="dash-kpi-icon">💵</div>
            </div>
            <div className="dash-kpi-value">{inr(report.cash)}</div>
          </div>

          <div className="card dash-kpi-sm" style={{ "--accent": "#2563eb", "--accent-bg": "#eff6ff" }}>
            <div className="dash-kpi-top">
              <div className="dash-kpi-label">UPI</div>
              <div className="dash-kpi-icon">📱</div>
            </div>
            <div className="dash-kpi-value">{inr(report.upi)}</div>
          </div>

          <div className="card dash-kpi-sm" style={{ "--accent": "#7c3aed", "--accent-bg": "#f5f3ff" }}>
            <div className="dash-kpi-top">
              <div className="dash-kpi-label">Card</div>
              <div className="dash-kpi-icon">💳</div>
            </div>
            <div className="dash-kpi-value">{inr(report.card)}</div>
          </div>

          <div className="card dash-kpi-sm" style={{ "--accent": "#dc2626", "--accent-bg": "#fef2f2" }}>
            <div className="dash-kpi-top">
              <div className="dash-kpi-label">Total expenses</div>
              <div className="dash-kpi-icon">🧾</div>
            </div>
            <div className="dash-kpi-value">{inr(report.totalExpenses)}</div>
          </div>
        </div>
      </details>

      <div className="dash-main-grid">
        <div className="card dash-chart-card">
          <div className="dash-card-head">
            <h3>Sales this week</h3>
            <SearchableSelect
              className="dash-select-sm"
              value={chartDays}
              options={CHART_SPANS.map(([d, label]) => ({ value: d, label }))}
              onChange={setChartDays}
            />
          </div>
          <div className="dash-chart-wrap">
            <SalesTrendChart data={chartData} />
          </div>
        </div>

        <div className="card dash-alerts-card">
          <div className="dash-card-head">
            <h3>Action needed</h3>
          </div>
          {visibleAlerts.length === 0 ? (
            <div className="dash-alert-empty">✅ All caught up — no alerts right now.</div>
          ) : (
            visibleAlerts.map((a) => (
              <div className="dash-alert-row" key={a.key}>
                <div className={"dash-alert-icon " + a.tone}>{a.icon}</div>
                <div>
                  <div className="dash-alert-title">{a.title}</div>
                  <div className="dash-alert-sub">{a.sub}</div>
                </div>
              </div>
            ))
          )}
          {onViewInventory && (
            <button type="button" className="dash-link" onClick={onViewInventory}>
              {moreAlertsCount > 0 ? `View all alerts (+${moreAlertsCount} more) →` : "View all alerts →"}
            </button>
          )}
        </div>
      </div>

      <div className="dash-main-grid">
        <div className="card">
          <div className="dash-card-head">
            <h3>🏆 Top selling items</h3>
            {onViewMenu && <button type="button" className="dash-link" onClick={onViewMenu}>View all items →</button>}
          </div>
          <table className="table table-cards">
            <thead><tr><th>Item</th><th>Category</th><th>Qty sold</th><th>Sales</th></tr></thead>
            <tbody>
              {report.topItems.map(([key, v]) => {
                const img = imageByName[v.name];
                return (
                  <tr key={key}>
                    <td data-label="" className="tc-title">
                      <div className="dash-item-name-row">
                        {img ? (
                          <img src={img} alt="" className="dash-item-thumb" />
                        ) : (
                          <span className="dash-item-thumb dash-item-thumb-fallback">{(v.name || "?")[0]?.toUpperCase()}</span>
                        )}
                        <span style={{ fontWeight: 700 }}>{key}</span>
                      </div>
                    </td>
                    <td data-label="Category" className="muted">{v.category}</td>
                    <td data-label="Qty sold">{v.qty}</td>
                    <td data-label="Sales">{inr(v.revenue)}</td>
                  </tr>
                );
              })}
              {report.topItems.length === 0 && <tr><td colSpan={4} className="muted">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card">
          <div className="dash-card-head">
            <h3>Recent activity</h3>
            {onViewHistory && <button type="button" className="dash-link" onClick={onViewHistory}>View all →</button>}
          </div>
          {activity.length === 0 ? (
            <div className="dash-alert-empty">Nothing recorded yet.</div>
          ) : (
            activity.map((e, idx) => (
              <div className="dash-activity-row" key={idx}>
                <div className={"dash-activity-icon " + e.type}>
                  {e.type === "sale" ? "🛒" : e.type === "purchase" ? "📦" : "🧾"}
                </div>
                <div className="dash-activity-item">
                  <div>
                    <div className="dash-activity-title">{e.title}</div>
                    <div className="dash-activity-sub">{e.sub}</div>
                  </div>
                  <div className="dash-activity-time">{fmtTime(e.time)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <p className="section-title">Detailed breakdown{filtersActive ? " (filtered)" : ""}</p>
      <div className="summary-grid">
        <div className="card" style={{ overflowX: "auto" }}>
          <p className="section-title" style={{ marginTop: 0 }}>📊 Sales by category</p>
          <table className="table">
            <thead><tr><th>Category</th><th>Revenue</th></tr></thead>
            <tbody>
              {report.catSales.map(([c, amt], idx) => {
                const top = report.catSales[0]?.[1] || 1;
                const pct = Math.round((amt / top) * 100);
                return (
                  <tr key={c}>
                    <td style={{ fontWeight: 600 }}>
                      <div className="cat-name-row">
                        <span className={"rank-badge" + (idx === 0 ? " top1" : idx === 1 ? " top2" : idx === 2 ? " top3" : "")}>{idx + 1}</span>
                        {c}
                      </div>
                      <div className="bar-track">
                        <div className="bar-fill" style={{ width: Math.max(4, pct) + "%" }} />
                      </div>
                    </td>
                    <td style={{ verticalAlign: "top" }}>
                      <div>{inr(amt)}</div>
                      <div className="cat-pct">{pct}%</div>
                    </td>
                  </tr>
                );
              })}
              {report.catSales.length === 0 && <tr><td colSpan={2} className="muted">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card" style={{ overflowX: "auto" }}>
          <p className="section-title" style={{ marginTop: 0 }}>🛒 Purchases by category</p>
          <table className="table">
            <thead><tr><th>Category</th><th>Amount</th></tr></thead>
            <tbody>
              {report.purchByCat.map(([c, amt], idx) => {
                const top = report.purchByCat[0]?.[1] || 1;
                const pct = Math.round((amt / top) * 100);
                return (
                  <tr key={c} style={purchCat !== "all" && purchCat !== c ? { opacity: 0.4 } : undefined}>
                    <td style={{ fontWeight: 600 }}>
                      <div className="cat-name-row">
                        <span className={"rank-badge" + (idx === 0 ? " top1" : idx === 1 ? " top2" : idx === 2 ? " top3" : "")}>{idx + 1}</span>
                        {c}
                      </div>
                      <div className="bar-track">
                        <div className="bar-fill red" style={{ width: Math.max(4, pct) + "%" }} />
                      </div>
                    </td>
                    <td style={{ verticalAlign: "top" }}>
                      <div>{inr(amt)}</div>
                      <div className="cat-pct">{pct}%</div>
                    </td>
                  </tr>
                );
              })}
              {report.purchByCat.length === 0 && <tr><td colSpan={2} className="muted">No purchases in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card" style={{ overflowX: "auto" }}>
          <p className="section-title" style={{ marginTop: 0 }}>🧾 Expenses by category</p>
          <table className="table">
            <thead><tr><th>Category</th><th>Amount</th></tr></thead>
            <tbody>
              {report.expByCat.map(([c, amt], idx) => {
                const top = report.expByCat[0]?.[1] || 1;
                const pct = Math.round((amt / top) * 100);
                return (
                  <tr key={c} style={expCat !== "all" && expCat !== c ? { opacity: 0.4 } : undefined}>
                    <td style={{ fontWeight: 600 }}>
                      <div className="cat-name-row">
                        <span className={"rank-badge" + (idx === 0 ? " top1" : idx === 1 ? " top2" : idx === 2 ? " top3" : "")}>{idx + 1}</span>
                        {c}
                      </div>
                      <div className="bar-track">
                        <div className="bar-fill red" style={{ width: Math.max(4, pct) + "%" }} />
                      </div>
                    </td>
                    <td style={{ verticalAlign: "top" }}>
                      <div>{inr(amt)}</div>
                      <div className="cat-pct">{pct}%</div>
                    </td>
                  </tr>
                );
              })}
              {report.expByCat.length === 0 && <tr><td colSpan={2} className="muted">No expenses in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
