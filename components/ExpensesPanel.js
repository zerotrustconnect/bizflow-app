"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, limit,
  addDoc, deleteDoc, doc, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";

const CATEGORIES = ["Milk & Dairy", "Fruits & Vegetables", "Groceries", "Gas / Fuel", "Packaging", "Rent", "Staff", "Electricity", "Other"];

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function ExpensesPanel() {
  const [expenses, setExpenses] = useState([]);
  const [desc, setDesc] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayStr());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "expenses"), orderBy("date", "desc"), limit(100));
    return onSnapshot(q, (snap) =>
      setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  async function addExpense(e) {
    e.preventDefault();
    if (!desc.trim() || !amount) return;
    setBusy(true);
    await addDoc(collection(db, "expenses"), {
      description: desc.trim(),
      category,
      amount: Number(amount),
      date: Timestamp.fromDate(new Date(date + "T12:00:00")),
      createdAt: serverTimestamp(),
    });
    setDesc(""); setAmount(""); setBusy(false);
  }

  async function remove(x) {
    if (confirm(`Delete expense "${x.description}" (${inr(x.amount)})?`)) {
      await deleteDoc(doc(db, "expenses", x.id));
    }
  }

  return (
    <div>
      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>Log an expense</p>
        <form onSubmit={addExpense} className="row">
          <div style={{ flex: 2, minWidth: 160 }}>
            <label className="label">Description / vendor</label>
            <input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Milk from Ravi dairy" required />
          </div>
          <div style={{ flex: 1, minWidth: 150 }}>
            <label className="label">Category</label>
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 100 }}>
            <label className="label">Amount (₹)</label>
            <input className="input" type="number" min="0" step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="120" required />
          </div>
          <div style={{ minWidth: 150 }}>
            <label className="label">Date</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div style={{ alignSelf: "flex-end" }}>
            <button className="btn" disabled={busy}>Add</button>
          </div>
        </form>
      </div>

      <p className="section-title">Recent expenses</p>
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
                  <td><button className="btn-ghost" onClick={() => remove(x)}>Delete</button></td>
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
