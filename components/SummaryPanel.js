"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, startOf, tsToDate } from "@/lib/format";

const PERIODS = [
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "all", label: "All time" },
];

export default function SummaryPanel() {
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [period, setPeriod] = useState("month");

  useEffect(() => {
    const u1 = onSnapshot(collection(db, "sales"), (snap) =>
      setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "expenses"), (snap) =>
      setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => { u1(); u2(); };
  }, []);

  const { totalSales, totalExpenses, orders, topItems, byCategory } = useMemo(() => {
    const from = startOf(period);
    const inPeriod = (ts) => {
      const d = tsToDate(ts);
      return d && d >= from;
    };

    const s = sales.filter((x) => inPeriod(x.createdAt));
    const e = expenses.filter((x) => inPeriod(x.date || x.createdAt));

    const totalSales = s.reduce((sum, x) => sum + (x.total || 0), 0);
    const totalExpenses = e.reduce((sum, x) => sum + (x.amount || 0), 0);

    // Top-selling items
    const itemMap = {};
    for (const sale of s) {
      for (const it of sale.items || []) {
        if (!itemMap[it.name]) itemMap[it.name] = { qty: 0, revenue: 0 };
        itemMap[it.name].qty += it.qty;
        itemMap[it.name].revenue += it.qty * it.price;
      }
    }
    const topItems = Object.entries(itemMap)
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 8);

    // Expenses by category
    const catMap = {};
    for (const x of e) {
      catMap[x.category || "Other"] = (catMap[x.category || "Other"] || 0) + (x.amount || 0);
    }
    const byCategory = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

    return { totalSales, totalExpenses, orders: s.length, topItems, byCategory };
  }, [sales, expenses, period]);

  const profit = totalSales - totalExpenses;

  return (
    <div>
      <div className="tabs" style={{ margin: "0 0 16px" }}>
        {PERIODS.map((p) => (
          <button
            key={p.id}
            className={"tab" + (period === p.id ? " active" : "")}
            onClick={() => setPeriod(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="stat-grid">
        <div className="card stat">
          <div className="k">Total sales</div>
          <div className="v green">{inr(totalSales)}</div>
          <div className="muted">{orders} orders</div>
        </div>
        <div className="card stat">
          <div className="k">Total expenses</div>
          <div className="v red">{inr(totalExpenses)}</div>
        </div>
        <div className="card stat">
          <div className="k">Net profit</div>
          <div className={"v " + (profit >= 0 ? "green" : "red")}>{inr(profit)}</div>
          <div className="muted">Sales − Expenses</div>
        </div>
      </div>

      <div className="pos-layout">
        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Top-selling items</p>
          <table className="table">
            <thead><tr><th>Item</th><th>Qty sold</th><th>Revenue</th></tr></thead>
            <tbody>
              {topItems.map(([name, v]) => (
                <tr key={name}>
                  <td style={{ fontWeight: 600 }}>{name}</td>
                  <td>{v.qty}</td>
                  <td>{inr(v.revenue)}</td>
                </tr>
              ))}
              {topItems.length === 0 && <tr><td colSpan={3} className="muted">No sales in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card">
          <p className="section-title" style={{ marginTop: 0 }}>Expenses by category</p>
          <table className="table">
            <thead><tr><th>Category</th><th>Amount</th></tr></thead>
            <tbody>
              {byCategory.map(([cat, amt]) => (
                <tr key={cat}>
                  <td style={{ fontWeight: 600 }}>{cat}</td>
                  <td>{inr(amt)}</td>
                </tr>
              ))}
              {byCategory.length === 0 && <tr><td colSpan={2} className="muted">No expenses in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
