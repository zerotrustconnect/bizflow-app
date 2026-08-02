"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, limit,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, Timestamp, setDoc, arrayUnion,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, EXPENSE_CATEGORIES, mergeCats } from "@/lib/constants";

const CATEGORIES = EXPENSE_CATEGORIES;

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

export default function ExpensesPanel({ role, shopId, defaultShopId, settings = {} }) {
  const allCats = mergeCats(CATEGORIES, settings.expenseCategories);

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

  useEffect(() => {
    const q = query(collection(db, "expenses"), orderBy("date", "desc"), limit(300));
    return onSnapshot(q, (snap) =>
      setAll(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  // only non-purchase expenses here (purchases have their own tab)
  const expenses = all.filter(
    (x) => !x.qty && matchShop(x.shopId, shopId, defaultShopId)
  );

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
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn-small" onClick={() => startEdit(x)}>Edit</button>{" "}
                    <button className="btn-ghost" onClick={() => remove(x)}>Delete</button>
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
