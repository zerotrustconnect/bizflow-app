"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, rangeOf, tsToDate } from "@/lib/format";
import { matchShop, CATEGORY_OPTIONS, PURCHASE_CATEGORIES, EXPENSE_CATEGORIES, mergeCats } from "@/lib/constants";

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

export default function SummaryPanel({ shops = [], defaultShopId, settings = {} }) {
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [menuItems, setMenuItems] = useState([]);

  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cat, setCat] = useState("all");
  const [itemName, setItemName] = useState("all");
  const [expCat, setExpCat] = useState("all");
  const [purchCat, setPurchCat] = useState("all");
  const [shopFilter, setShopFilter] = useState("all");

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
    return () => { u1(); u2(); u3(); };
  }, []);

  const menuMap = useMemo(() => {
    const m = {};
    for (const mi of menuItems) m[mi.id] = mi;
    return m;
  }, [menuItems]);

  const enrich = (it) => ({
    ...it,
    category: it.category || menuMap[it.itemId]?.category || "Other",
  });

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
    const inRange = (ts) => {
      const d = tsToDate(ts);
      return d && d >= start && (!end || d < end);
    };
    const matches = (it) =>
      (cat === "all" || it.category === cat) &&
      (itemName === "all" || it.name === itemName);

    let totalSales = 0, cash = 0, gpay = 0, orders = 0;
    const itemMap = {}, catSales = {};

    const effShop = shopFilter === "all" ? null : shopFilter;
    for (const s of sales.filter((x) => inRange(x.createdAt) && matchShop(x.shopId, effShop, defaultShopId))) {
      const its = (s.items || []).map(enrich).filter(matches);
      if (its.length === 0) continue;
      const lineTotal = its.reduce((sum, it) => sum + it.price * it.qty, 0);
      orders++;
      totalSales += lineTotal;
      if ((s.paymentMethod || "Cash") === "GPay") gpay += lineTotal;
      else cash += lineTotal;
      for (const it of its) {
        const key = it.name + (it.variant ? " · " + it.variant : "");
        if (!itemMap[key]) itemMap[key] = { qty: 0, revenue: 0 };
        itemMap[key].qty += it.qty;
        itemMap[key].revenue += it.price * it.qty;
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
      return Object.entries(m).sort((a, b) => b[1] - a[1]);
    };

    return {
      totalSales, cash, gpay, orders,
      purchTotal, otherTotal,
      totalExpenses: purchTotal + otherTotal,
      topItems: Object.entries(itemMap).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 12),
      catSales: Object.entries(catSales).sort((a, b) => b[1] - a[1]),
      purchByCat: byCat(purchases),
      expByCat: byCat(others),
    };
  }, [sales, expenses, period, from, to, cat, itemName, expCat, purchCat, shopFilter, defaultShopId]); // eslint-disable-line react-hooks/exhaustive-deps

  const profit = report.totalSales - report.totalExpenses;
  const filtersActive = cat !== "all" || itemName !== "all" || expCat !== "all" || purchCat !== "all";

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="filter-bar">
          {shops.length > 0 && (
            <div className="f">
              <label className="label">Shop</label>
              <select className="input" value={shopFilter} onChange={(e) => setShopFilter(e.target.value)}>
                <option value="all">All shops</option>
                {shops.map((sh) => <option key={sh.id} value={sh.id}>{sh.name}</option>)}
              </select>
            </div>
          )}
          <div className="f">
            <label className="label">Period</label>
            <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div>
          {period === "custom" && (
            <>
              <div className="f">
                <label className="label">From</label>
                <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="f">
                <label className="label">To</label>
                <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </>
          )}
          <div className="f">
            <label className="label">Category</label>
            <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="all">All categories</option>
              {catOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="f">
            <label className="label">Item</label>
            <select className="input" value={itemName} onChange={(e) => setItemName(e.target.value)}>
              <option value="all">All items</option>
              {itemOptions.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="f">
            <label className="label">Purchase category</label>
            <select className="input" value={purchCat} onChange={(e) => setPurchCat(e.target.value)}>
              <option value="all">All purchases</option>
              {purchCatOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="f">
            <label className="label">Expense category</label>
            <select className="input" value={expCat} onChange={(e) => setExpCat(e.target.value)}>
              <option value="all">All expenses</option>
              {expCatOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {filtersActive && (
            <button
              className="btn-small"
              style={{ alignSelf: "flex-end", padding: "10px 14px" }}
              onClick={() => { setCat("all"); setItemName("all"); setExpCat("all"); setPurchCat("all"); }}
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      <div className="stat-grid">
        <div className="card stat">
          <div className="k">Total sales</div>
          <div className="v green">{inr(report.totalSales)}</div>
          <div className="muted">{report.orders} orders</div>
        </div>
        <div className="card stat">
          <div className="k">💵 Cash</div>
          <div className="v">{inr(report.cash)}</div>
        </div>
        <div className="card stat">
          <div className="k">📱 GPay</div>
          <div className="v">{inr(report.gpay)}</div>
        </div>
        <div className="card stat">
          <div className="k">Total expenses</div>
          <div className="v red">{inr(report.totalExpenses)}</div>
          <div className="muted">🛒 {inr(report.purchTotal)} · 🧾 {inr(report.otherTotal)}</div>
        </div>
        <div className="card stat">
          <div className="k" style={{ color: "var(--ink)", fontWeight: 800 }}>NET PROFIT</div>
          <div className={"v " + (profit >= 0 ? "green" : "red")} style={{ fontWeight: 800 }}>{inr(profit)}</div>
          <div className="muted">Sales − Expenses{filtersActive ? " (filtered)" : ""}</div>
        </div>
      </div>

      <div className="stat-grid">
        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Sales by category</p>
          <table className="table">
            <thead><tr><th>Category</th><th>Revenue</th></tr></thead>
            <tbody>
              {report.catSales.map(([c, amt]) => (
                <tr key={c}>
                  <td style={{ fontWeight: 600 }}>
                    {c}
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: Math.max(4, (amt / (report.catSales[0]?.[1] || 1)) * 100) + "%" }} />
                    </div>
                  </td>
                  <td style={{ verticalAlign: "top" }}>{inr(amt)}</td>
                </tr>
              ))}
              {report.catSales.length === 0 && <tr><td colSpan={2} className="muted">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Item sales</p>
          <table className="table">
            <thead><tr><th>Item</th><th>Qty</th><th>Revenue</th></tr></thead>
            <tbody>
              {report.topItems.map(([name, v], idx) => (
                <tr key={name}>
                  <td style={{ fontWeight: 600 }}>
                    <span className="rank">{idx + 1}.</span>
                    {name}
                  </td>
                  <td>{v.qty}</td>
                  <td>{inr(v.revenue)}</td>
                </tr>
              ))}
              {report.topItems.length === 0 && <tr><td colSpan={3} className="muted">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>🛒 Purchases by category</p>
          <table className="table">
            <thead><tr><th>Category</th><th>Amount</th></tr></thead>
            <tbody>
              {report.purchByCat.map(([c, amt]) => (
                <tr key={c} style={purchCat !== "all" && purchCat !== c ? { opacity: 0.4 } : undefined}>
                  <td style={{ fontWeight: 600 }}>
                    {c}
                    <div className="bar-track">
                      <div className="bar-fill red" style={{ width: Math.max(4, (amt / (report.purchByCat[0]?.[1] || 1)) * 100) + "%" }} />
                    </div>
                  </td>
                  <td style={{ verticalAlign: "top" }}>{inr(amt)}</td>
                </tr>
              ))}
              {report.purchByCat.length === 0 && <tr><td colSpan={2} className="muted">No purchases in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>🧾 Expenses by category</p>
          <table className="table">
            <thead><tr><th>Category</th><th>Amount</th></tr></thead>
            <tbody>
              {report.expByCat.map(([c, amt]) => (
                <tr key={c} style={expCat !== "all" && expCat !== c ? { opacity: 0.4 } : undefined}>
                  <td style={{ fontWeight: 600 }}>
                    {c}
                    <div className="bar-track">
                      <div className="bar-fill red" style={{ width: Math.max(4, (amt / (report.expByCat[0]?.[1] || 1)) * 100) + "%" }} />
                    </div>
                  </td>
                  <td style={{ verticalAlign: "top" }}>{inr(amt)}</td>
                </tr>
              ))}
              {report.expByCat.length === 0 && <tr><td colSpan={2} className="muted">No expenses in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
