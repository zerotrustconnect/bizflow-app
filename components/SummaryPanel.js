"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, rangeOf, tsToDate } from "@/lib/format";
import { matchShop } from "@/lib/constants";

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

export default function SummaryPanel({ shops = [], defaultShopId }) {
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [menuItems, setMenuItems] = useState([]);

  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cat, setCat] = useState("all");
  const [itemName, setItemName] = useState("all");
  const [variant, setVariant] = useState("all");
  const [expCat, setExpCat] = useState("all");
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

  // Lookup for older sales that were saved before category/variant were stored
  const menuMap = useMemo(() => {
    const m = {};
    for (const mi of menuItems) m[mi.id] = mi;
    return m;
  }, [menuItems]);

  const enrich = (it) => ({
    ...it,
    category: it.category || menuMap[it.itemId]?.category || "Other",
    variant: it.variant || menuMap[it.itemId]?.variant || "",
  });

  // Filter options
  const { catOptions, itemOptions, variantOptions, expCatOptions } = useMemo(() => {
    const cats = new Set(), names = new Set(), vars = new Set(), ecats = new Set();
    for (const mi of menuItems) {
      if (mi.category) cats.add(mi.category);
      names.add(mi.name);
      if (mi.variant) vars.add(mi.variant);
    }
    for (const s of sales) {
      for (const raw of s.items || []) {
        const it = enrich(raw);
        cats.add(it.category);
        names.add(it.name);
        if (it.variant) vars.add(it.variant);
      }
    }
    for (const x of expenses) ecats.add(x.category || "Other");
    return {
      catOptions: [...cats].sort(),
      itemOptions: [...names].sort(),
      variantOptions: [...vars].sort(),
      expCatOptions: [...ecats].sort(),
    };
  }, [menuItems, sales, expenses]); // eslint-disable-line react-hooks/exhaustive-deps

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
      (itemName === "all" || it.name === itemName) &&
      (variant === "all" || it.variant === variant);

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

    const expInRange = expenses.filter((x) => inRange(x.date || x.createdAt) && matchShop(x.shopId, effShop, defaultShopId));
    const expFiltered = expInRange.filter((x) => expCat === "all" || (x.category || "Other") === expCat);
    const totalExpenses = expFiltered.reduce((sum, x) => sum + (x.amount || 0), 0);
    const expByCat = {};
    for (const x of expInRange) {
      expByCat[x.category || "Other"] = (expByCat[x.category || "Other"] || 0) + (x.amount || 0);
    }

    return {
      totalSales, cash, gpay, orders, totalExpenses,
      topItems: Object.entries(itemMap).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 12),
      catSales: Object.entries(catSales).sort((a, b) => b[1] - a[1]),
      expByCat: Object.entries(expByCat).sort((a, b) => b[1] - a[1]),
    };
  }, [sales, expenses, period, from, to, cat, itemName, variant, expCat, shopFilter, defaultShopId]); // eslint-disable-line react-hooks/exhaustive-deps

  const profit = report.totalSales - report.totalExpenses;
  const filtersActive = cat !== "all" || itemName !== "all" || variant !== "all" || expCat !== "all";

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
            <label className="label">Variant</label>
            <select className="input" value={variant} onChange={(e) => setVariant(e.target.value)}>
              <option value="all">All variants</option>
              {variantOptions.map((v) => <option key={v} value={v}>{v}</option>)}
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
              onClick={() => { setCat("all"); setItemName("all"); setVariant("all"); setExpCat("all"); }}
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
          <p className="section-title" style={{ marginTop: 0 }}>Item &amp; variant sales</p>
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
          <p className="section-title" style={{ marginTop: 0 }}>Expenses by category</p>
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
