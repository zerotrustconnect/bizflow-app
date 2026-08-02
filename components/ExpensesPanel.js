"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, Timestamp, setDoc, arrayUnion,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate, rangeOf } from "@/lib/format";
import { matchShop, EXPENSE_CATEGORIES, mergeCats } from "@/lib/constants";
import { downloadCsv } from "@/lib/csv";
import { buildReportPdf } from "@/lib/pdf";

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

export default function ExpensesPanel({ role, shopId, defaultShopId, shops = [], settings = {} }) {
  const allCats = mergeCats(CATEGORIES, settings.expenseCategories);
  const shopName = shops.find((s) => s.id === shopId)?.name || "All shops";

  async function addNewCategory() {
    const n = prompt("New expense category name:");
    if (!n || !n.trim()) return null;
    const name = n.trim();
    await setDoc(doc(db, "settings", "app"), { expenseCategories: arrayUnion(name) }, { merge: true });
    return name;
  }

  const isOwner = role === "owner";
  const [all, setAll] = useState([]);
  const [desc, setDesc] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayStr());
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState(null);

  // Report filters
  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");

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

  function exportReport() {
    const rows = expenses.map((x) => {
      const d = tsToDate(x.date);
      return [
        d ? d.toLocaleDateString("en-IN") : "",
        x.description || "",
        x.category || "",
        x.amount || 0,
      ];
    });
    downloadCsv("expense-report-" + period + "-" + todayStr() + ".csv", ["Date", "Description", "Category", "Amount"], rows);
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
      title: "Expense Report",
      periodLabel: PERIODS.find(([id]) => id === period)?.[1] || period,
      totalsLines: [
        "Total Expenses: " + inr(totalAmount) + "   ·   " + expenses.length + " expense" + (expenses.length === 1 ? "" : "s"),
      ],
      columns: ["Date", "Description", "Category", "Amount"],
      rows,
      filename: "expense-report-" + period + "-" + todayStr() + ".pdf",
    });
  }

  function startEdit(x) {
    setEditId(x.id);
    setDesc(x.description || "");
    setCategory(x.category || CATEGORIES[0]);
    setAmount(String(x.amount || ""));
    setDate(toDateStr(x.date) || todayStr());
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null);
    setDesc(""); setAmount("");
  }

  async function addExpense(e) {
    e.preventDefault();
    if (!desc.trim() || !amount) return;
    setBusy(true);
    const effectiveDate = isOwner ? date : todayStr();
    const payload = {
      type: "other",
      description: desc.trim(),
      category,
      amount: Number(amount),
      date: Timestamp.fromDate(new Date(effectiveDate + "T12:00:00")),
    };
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
    setDesc(""); setAmount("");
    setBusy(false);
  }

  async function remove(x) {
    if (confirm(`Delete expense "${x.description}" (${inr(x.amount)})?`)) {
      await deleteDoc(doc(db, "expenses", x.id));
    }
  }

  return (
    <div>
      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>{editId ? "Edit expense" : "Log an expense"}</p>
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
            <label className="label">Category</label>
            <select
              className="input"
              value={category}
              onChange={async (e) => {
                if (e.target.value === "__add__") {
                  const n = await addNewCategory();
                  if (n) setCategory(n);
                } else setCategory(e.target.value);
              }}
            >
              {allCats.map((c) => <option key={c}>{c}</option>)}
              <option value="__add__">➕ Add new category…</option>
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
            <button className="btn" disabled={busy}>{busy ? "Saving…" : editId ? "✓ Update" : "Add"}</button>
          </div>
        </form>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Expense report</p>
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

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr><th>Date</th><th>Description</th><th>Category</th><th>Amount</th><th></th></tr>
          </thead>
          <tbody>
            {expenses.map((x) => {
              const d = tsToDate(x.date);
              return (
                <tr key={x.id}>
                  <td className="muted">{d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                  <td style={{ fontWeight: 600 }}>{x.description}</td>
                  <td className="muted">{x.category}</td>
                  <td style={{ fontWeight: 700, color: "var(--red)" }}>{inr(x.amount)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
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
