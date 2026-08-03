"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate, rangeOf } from "@/lib/format";
import { matchShop, EXPENSE_CATEGORIES, effectiveCategories } from "@/lib/constants";
import { downloadCsv } from "@/lib/csv";
import { buildReportPdf } from "@/lib/pdf";
import { confirmDialog } from "@/lib/confirmDialog";
import CategoryManager from "@/components/CategoryManager";

const CATEGORIES = EXPENSE_CATEGORIES;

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

const SWATCHES = ["#0f766e", "#0891b2", "#2563eb", "#7c3aed", "#d97706", "#dc2626", "#16a34a", "#db2777"];

function toDateStr(ts) {
  const d = ts && typeof ts.toDate === "function" ? ts.toDate() : null;
  if (!d) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function OpExPanel({ role, shopId, defaultShopId, shops = [], settings = {} }) {
  const allCats = effectiveCategories(CATEGORIES, settings, "expenseCategories");
  const shopName = shops.find((s) => s.id === shopId)?.name || "All shops";

  const isOwner = role === "owner";
  const [all, setAll] = useState([]);
  const [desc, setDesc] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayStr());
  const [recurring, setRecurring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState(null);
  const [error, setError] = useState("");

  // Report filters
  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");

  // If the selected category gets renamed or deleted via Manage, fall back
  // to the first available one instead of leaving a stale/blank selection.
  useEffect(() => {
    if (allCats.length && !allCats.includes(category)) setCategory(allCats[0]);
  }, [allCats]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let start, end;
    if (period === "custom") {
      start = from ? new Date(from + "T00:00:00") : new Date(0);
      if (to) { end = new Date(to + "T00:00:00"); end.setDate(end.getDate() + 1); }
      else end = null;
    } else {
      [start, end] = rangeOf(period);
    }
    const clauses = [where("date", ">=", Timestamp.fromDate(start))];
    if (end) clauses.push(where("date", "<", Timestamp.fromDate(end)));
    const q = query(collection(db, "expenses"), ...clauses, orderBy("date", "desc"));
    return onSnapshot(q, (snap) =>
      setAll(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, [period, from, to]);

  // only non-purchase expenses here (purchases have their own tab)
  const term = search.trim().toLowerCase();
  const expenses = all.filter(
    (x) =>
      !x.qty &&
      matchShop(x.shopId, shopId, defaultShopId) &&
      (catFilter === "all" || (x.category || "Other") === catFilter) &&
      (!term || (x.description || "").toLowerCase().includes(term))
  );
  const totalAmount = expenses.reduce((s, x) => s + (x.amount || 0), 0);

  // Days spanned by the selected period, for the "avg daily" KPI.
  const daySpan = useMemo(() => {
    if (period === "today") return 1;
    let start, end;
    if (period === "custom") {
      start = from ? new Date(from + "T00:00:00") : null;
      end = to ? new Date(to + "T00:00:00") : new Date();
    } else {
      [start, end] = rangeOf(period);
    }
    if (!start) return 30;
    const days = Math.max(1, Math.round((Math.min(end, new Date()) - start) / 86400000));
    return days;
  }, [period, from, to]);

  const categoryBreakdown = useMemo(() => {
    const sums = {};
    for (const x of expenses) {
      const c = x.category || "Other";
      sums[c] = (sums[c] || 0) + (x.amount || 0);
    }
    const rows = Object.entries(sums).map(([cat, amt], i) => ({
      cat, amt, pct: totalAmount > 0 ? (amt / totalAmount) * 100 : 0, color: SWATCHES[i % SWATCHES.length],
    }));
    rows.sort((a, b) => b.amt - a.amt);
    return rows;
  }, [expenses, totalAmount]);

  function exportReport() {
    const rows = expenses.map((x) => {
      const d = tsToDate(x.date);
      return [
        d ? d.toLocaleDateString("en-IN") : "",
        x.description || "",
        x.category || "",
        x.amount || 0,
        x.recurring ? "Yes" : "No",
      ];
    });
    downloadCsv("opex-report-" + period + "-" + todayStr() + ".csv", ["Date", "Description", "Category", "Amount", "Recurring"], rows);
  }

  function exportPdf() {
    const rows = expenses.map((x) => {
      const d = tsToDate(x.date);
      return [
        d ? d.toLocaleDateString("en-IN") : "",
        x.description || "",
        x.category || "",
        inr(x.amount || 0),
      ];
    });
    buildReportPdf({
      shopName,
      title: "Operating Expense (OpEx) Report",
      periodLabel: PERIODS.find(([id]) => id === period)?.[1] || period,
      totalsLines: [
        "Total OpEx: " + inr(totalAmount) + "   ·   " + expenses.length + " expense" + (expenses.length === 1 ? "" : "s"),
      ],
      columns: ["Date", "Description", "Category", "Amount"],
      rows,
      filename: "opex-report-" + period + "-" + todayStr() + ".pdf",
    });
  }

  function startEdit(x) {
    setEditId(x.id);
    setDesc(x.description || "");
    setCategory(x.category || CATEGORIES[0]);
    setAmount(String(x.amount || ""));
    setDate(toDateStr(x.date) || todayStr());
    setRecurring(x.recurring === true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null);
    setDesc(""); setAmount(""); setRecurring(false);
  }

  async function addExpense(e) {
    e.preventDefault();
    if (!desc.trim() || !amount) return;
    setBusy(true);
    setError("");
    const effectiveDate = isOwner ? date : todayStr();
    const payload = {
      type: "other",
      description: desc.trim(),
      category,
      amount: Number(amount),
      recurring,
      date: Timestamp.fromDate(new Date(effectiveDate + "T12:00:00")),
    };
    try {
      if (editId) {
        await updateDoc(doc(db, "expenses", editId), { ...payload, edited: true });
        setEditId(null);
      } else {
        await addDoc(collection(db, "expenses"), {
          ...payload,
          shopId: shopId || null,
          backdated: isOwner && effectiveDate !== todayStr(),
          createdAt: serverTimestamp(),
        });
      }
      setDesc(""); setAmount(""); setRecurring(false);
    } catch (err) {
      setError("Couldn't save: " + (err?.message || "unknown error"));
    }
    setBusy(false);
  }

  async function remove(x) {
    if (await confirmDialog(`Delete expense "${x.description}" (${inr(x.amount)})?`, { title: "Delete expense?", confirmText: "Delete", danger: true })) {
      await deleteDoc(doc(db, "expenses", x.id));
    }
  }

  return (
    <div>
      <div className="summary-grid" style={{ marginBottom: 16 }}>
        <div className="card stat stat2" style={{ "--accent": "#16a34a", "--accent-bg": "#f0fdf4" }}>
          <span className="stat-icon">💳</span>
          <div className="k">Total OpEx</div>
          <div className="v">{inr(totalAmount)}</div>
          <div className="muted">{expenses.length} transaction{expenses.length === 1 ? "" : "s"} · {PERIODS.find(([id]) => id === period)?.[1]}</div>
        </div>
        <div className="card stat stat2" style={{ "--accent": "#0891b2", "--accent-bg": "#ecfeff" }}>
          <span className="stat-icon">📅</span>
          <div className="k">Avg Daily OpEx</div>
          <div className="v">{inr(Math.round(totalAmount / daySpan))}</div>
          <div className="muted">Based on {daySpan} day{daySpan === 1 ? "" : "s"}</div>
        </div>
      </div>

      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>{editId ? "Edit expense" : "Record a new operating expense"}</p>
        {editId && (
          <div className="edit-banner">
            <span>✏️ Editing expense</span>
            <button type="button" className="btn-small" onClick={cancelEdit}>Cancel</button>
          </div>
        )}
        <p className="muted" style={{ marginBottom: 12 }}>
          For item purchases (milk, fruits, stock…) use the 🛒 Purchases tab — they update inventory automatically.
        </p>
        <form onSubmit={addExpense} className="row">
          <div style={{ flex: 2, minWidth: 180 }}>
            <label className="label">Description</label>
            <input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Shop rent for August" required />
          </div>
          <div style={{ flex: 1, minWidth: 150 }}>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 5 }}>
              <label className="label" style={{ marginBottom: 0 }}>Category</label>
              <CategoryManager
                settingsField="expenseCategories"
                baseCategories={CATEGORIES}
                settings={settings}
                label="expense categories"
                collectionPath="expenses"
                recordFilter={(d) => !d.qty}
                currentValue={category}
                onSelect={setCategory}
              />
            </div>
            <select
              className="input"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {allCats.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div style={{ minWidth: 120 }}>
            <label className="label">Amount (₹)</label>
            <input className="input" type="number" min="0" step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="500" required />
          </div>
          <div style={{ minWidth: 150 }}>
            <label className="label">Date{!isOwner && " (today only)"}</label>
            <input
              className="input"
              type="date"
              value={isOwner ? date : todayStr()}
              max={todayStr()}
              onChange={(e) => setDate(e.target.value)}
              disabled={!isOwner}
              required
            />
          </div>
          <div style={{ alignSelf: "flex-end" }}>
            <label className="switch-row" style={{ padding: "10px 0" }}>
              <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>🔁 Recurring / monthly</span>
            </label>
          </div>
          <div style={{ alignSelf: "flex-end" }}>
            <button className="btn" disabled={busy}>{busy ? "Saving…" : editId ? "✓ Update" : "Add Expense"}</button>
          </div>
        </form>
        {error && <p className="error">⚠️ {error}</p>}
      </div>

      {categoryBreakdown.length > 0 && (
        <div className="card" style={{ margin: "16px 0" }}>
          <p className="section-title" style={{ marginTop: 0 }}>OpEx by category ({PERIODS.find(([id]) => id === period)?.[1]})</p>
          {categoryBreakdown.map((r) => (
            <div className="cat-breakdown-row" key={r.cat}>
              <span className="cat-swatch" style={{ background: r.color }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="cat-breakdown-label">
                  <span>{r.cat}: {inr(r.amt)}</span>
                  <span className="muted">({r.pct.toFixed(1)}%)</span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: r.pct + "%", background: r.color }} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="filter-bar">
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
            <select className="input" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="all">All categories</option>
              {allCats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="f" style={{ maxWidth: 240 }}>
            <label className="label">Search</label>
            <input className="input" placeholder="🔍 Description…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="f row-actions" style={{ alignSelf: "flex-end", flex: "0 0 auto" }}>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportReport} disabled={expenses.length === 0}>
              ⬇ CSV
            </button>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportPdf} disabled={expenses.length === 0}>
              🖨️ PDF
            </button>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 10, marginBottom: 0 }}>
          <b style={{ color: "var(--ink)" }}>{inr(totalAmount)}</b> total · {expenses.length} expense{expenses.length === 1 ? "" : "s"}
        </p>
      </div>

      <p className="section-title">Recent OpEx transactions</p>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table table-cards">
          <thead>
            <tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th></th></tr>
          </thead>
          <tbody>
            {expenses.map((x) => {
              const d = tsToDate(x.date);
              return (
                <tr key={x.id}>
                  <td className="muted" data-label="Date">{d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                  <td data-label="Category">
                    <span className="cat-swatch" style={{ background: SWATCHES[allCats.indexOf(x.category || "Other") % SWATCHES.length] || "#94a3b8", marginRight: 8 }} />
                    <span className="muted">{x.category}</span>
                  </td>
                  <td style={{ fontWeight: 600 }} data-label="" className="tc-title">
                    {x.description}
                    {x.recurring && <span className="badge" style={{ marginLeft: 8, background: "#eff6ff", color: "#1d4ed8" }}>🔁 Recurring</span>}
                  </td>
                  <td style={{ fontWeight: 700, color: "var(--red)" }} data-label="Amount">{inr(x.amount)}</td>
                  <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                    <div className="row-actions">
                      <button className="btn-small" onClick={() => startEdit(x)}>Edit</button>
                      <button className="btn-ghost" onClick={() => remove(x)}>Delete</button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {expenses.length === 0 && (
              <tr><td colSpan={5} className="muted">No expenses logged yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
