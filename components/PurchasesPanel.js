"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where, getDocs,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, Timestamp, increment,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate, rangeOf } from "@/lib/format";
import { matchShop, PURCHASE_CATEGORIES, effectiveCategories } from "@/lib/constants";
import { downloadCsv } from "@/lib/csv";
import { buildReportPdf } from "@/lib/pdf";
import { confirmDialog } from "@/lib/confirmDialog";
import CategoryManager from "@/components/CategoryManager";

const CATEGORIES = PURCHASE_CATEGORIES; // base list; custom ones merged in-component
const UNITS = ["kg", "g", "litre", "ml", "pcs", "pack", "dozen", "box", "bag", "bottle"];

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

export default function PurchasesPanel({ role, shopId, defaultShopId, shops = [], settings = {} }) {
  const allCats = effectiveCategories(CATEGORIES, settings, "purchaseCategories");
  const shopName = shops.find((s) => s.id === shopId)?.name || "All shops";

  const isOwner = role === "owner";
  const [all, setAll] = useState([]);
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState(UNITS[0]);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [amount, setAmount] = useState("");
  const [expiry, setExpiry] = useState("");
  const [date, setDate] = useState(todayStr());
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState(null);
  const [editOld, setEditOld] = useState(null);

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

  // purchases = expense entries that carry a quantity
  const term = search.trim().toLowerCase();
  const purchases = all.filter(
    (x) =>
      x.qty &&
      matchShop(x.shopId, shopId, defaultShopId) &&
      (catFilter === "all" || (x.category || "Other") === catFilter) &&
      (!term || (x.description || "").toLowerCase().includes(term))
  );
  const totalAmount = purchases.reduce((s, x) => s + (x.amount || 0), 0);
  const knownItems = [...new Set(all.filter((x) => x.qty).map((x) => x.description).filter(Boolean))].sort();

  function exportReport() {
    const rows = purchases.map((x) => {
      const d = tsToDate(x.date);
      const e = tsToDate(x.expiry);
      return [
        d ? d.toLocaleDateString("en-IN") : "",
        x.description || "",
        x.category || "",
        x.qty || 0,
        x.unit || "",
        x.ratePerUnit != null ? x.ratePerUnit : "",
        x.amount || 0,
        e ? e.toLocaleDateString("en-IN") : "",
      ];
    });
    downloadCsv(
      "purchase-report-" + period + "-" + todayStr() + ".csv",
      ["Date", "Item", "Category", "Quantity", "Unit", "Rate", "Amount", "Expiry"],
      rows
    );
  }

  function exportPdf() {
    const rows = purchases.map((x) => {
      const d = tsToDate(x.date);
      const e = tsToDate(x.expiry);
      return [
        d ? d.toLocaleDateString("en-IN") : "",
        x.description || "",
        x.category || "",
        (x.qty || 0) + (x.unit ? " " + x.unit : ""),
        x.ratePerUnit != null ? inr(x.ratePerUnit) : "",
        inr(x.amount || 0),
        e ? e.toLocaleDateString("en-IN") : "—",
      ];
    });
    buildReportPdf({
      shopName,
      title: "Purchase Report",
      periodLabel: PERIODS.find(([id]) => id === period)?.[1] || period,
      totalsLines: [
        "Total Purchases: " + inr(totalAmount) + "   ·   " + purchases.length + " purchase" + (purchases.length === 1 ? "" : "s"),
      ],
      columns: ["Date", "Item", "Category", "Quantity", "Rate", "Amount", "Expiry"],
      rows,
      filename: "purchase-report-" + period + "-" + todayStr() + ".pdf",
    });
  }

  function onItemChange(v) {
    setItem(v);
    const prev = all.find(
      (x) => x.qty && (x.description || "").toLowerCase() === v.toLowerCase().trim()
    );
    if (prev) {
      if (prev.category) setCategory(prev.category);
      if (prev.unit) setUnit(prev.unit);
    }
  }

  const rate = Number(qty) > 0 && Number(amount) > 0 ? Number(amount) / Number(qty) : null;

  async function upsertInventory(name, q, unitV, cat, expiryStr) {
    const snap = await getDocs(
      query(collection(db, "inventory"), where("nameLower", "==", name.toLowerCase().trim()))
    );
    const match = snap.docs.find((d) => matchShop(d.data().shopId, shopId, defaultShopId));
    const expiryPatch = expiryStr
      ? { nextExpiry: Timestamp.fromDate(new Date(expiryStr + "T12:00:00")) }
      : {};
    if (match) {
      await updateDoc(doc(db, "inventory", match.id), {
        stock: increment(q),
        unit: unitV,
        category: cat,
        updatedAt: serverTimestamp(),
        ...expiryPatch,
      });
    } else {
      await addDoc(collection(db, "inventory"), {
        name: name.trim(),
        nameLower: name.toLowerCase().trim(),
        unit: unitV,
        category: cat,
        stock: q,
        lowThreshold: 2,
        shopId: shopId || null,
        createdAt: serverTimestamp(),
        ...expiryPatch,
      });
    }
  }

  function startEdit(x) {
    setEditId(x.id);
    setEditOld(x);
    setItem(x.description || "");
    setQty(String(x.qty || ""));
    setUnit(x.unit || UNITS[0]);
    setCategory(x.category || CATEGORIES[0]);
    setAmount(String(x.amount || ""));
    setExpiry(toDateStr(x.expiry));
    setDate(toDateStr(x.date) || todayStr());
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null); setEditOld(null);
    setItem(""); setQty(""); setAmount(""); setExpiry("");
  }

  async function addPurchase(e) {
    e.preventDefault();
    if (!item.trim() || !qty || !amount) return;
    setBusy(true);
    const effectiveDate = isOwner ? date : todayStr();
    const q = Number(qty);
    const payload = {
      type: "purchase",
      description: item.trim(),
      category,
      qty: q,
      unit,
      amount: Number(amount),
      ratePerUnit: Math.round((Number(amount) / q) * 100) / 100,
      expiry: expiry ? Timestamp.fromDate(new Date(expiry + "T12:00:00")) : null,
      date: Timestamp.fromDate(new Date(effectiveDate + "T12:00:00")),
    };
    try {
    if (editId) {
      await updateDoc(doc(db, "expenses", editId), { ...payload, edited: true });
      // adjust inventory: remove old quantity, add new
      if (editOld?.qty && editOld?.description) {
        await upsertInventory(editOld.description, -Number(editOld.qty), editOld.unit || unit, editOld.category || category, "");
      }
      await upsertInventory(item, q, unit, category, expiry);
      setEditId(null); setEditOld(null);
    } else {
      await addDoc(collection(db, "expenses"), {
        ...payload,
        shopId: shopId || null,
        backdated: isOwner && effectiveDate !== todayStr(),
        createdAt: serverTimestamp(),
      });
      await upsertInventory(item, q, unit, category, expiry);
    }
    setItem(""); setQty(""); setAmount(""); setExpiry("");
    } catch (err) {
      alert(
        "Could not save: " + (err.message || err) +
        (String(err).includes("permission")
          ? "\n\nTip: publish the updated Firestore rules (inventory collection) in the Firebase console."
          : "")
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(x) {
    if (
      await confirmDialog(
        `Delete purchase "${x.description}" (${inr(x.amount)})? Note: inventory stock is not reduced automatically.`,
        { title: "Delete purchase?", confirmText: "Delete", danger: true }
      )
    ) {
      await deleteDoc(doc(db, "expenses", x.id));
    }
  }

  return (
    <div>
      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>{editId ? "Edit purchase" : "Record a purchase"}</p>
        {editId && (
          <div className="edit-banner">
            <span>✏️ Editing purchase — inventory adjusts automatically</span>
            <button type="button" className="btn-small" onClick={cancelEdit}>Cancel</button>
          </div>
        )}
        <form onSubmit={addPurchase}>
          <div className="row" style={{ marginBottom: 12 }}>
            <div style={{ flex: 2, minWidth: 200 }}>
              <label className="label">Item</label>
              <input
                className="input"
                value={item}
                onChange={(e) => onItemChange(e.target.value)}
                placeholder="Jersey Milk"
                list="purchase-items"
                required
              />
              <datalist id="purchase-items">
                {knownItems.map((n) => <option key={n} value={n} />)}
              </datalist>
            </div>
            <div style={{ width: 100 }}>
              <label className="label">Quantity</label>
              <input className="input" type="number" min="0" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="2" required />
            </div>
            <div style={{ width: 110 }}>
              <label className="label">Unit</label>
              <select className="input" value={unit} onChange={(e) => setUnit(e.target.value)}>
                {UNITS.map((u) => <option key={u}>{u}</option>)}
              </select>
            </div>
            <div style={{ flex: 2, minWidth: 260 }}>
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 5 }}>
                <label className="label" style={{ marginBottom: 0 }}>Category</label>
                <CategoryManager
                  settingsField="purchaseCategories"
                  baseCategories={CATEGORIES}
                  settings={settings}
                  label="purchase categories"
                  collectionPath="expenses"
                  recordFilter={(d) => Boolean(d.qty)}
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
          </div>
          <div className="row">
            <div style={{ width: 160 }}>
              <label className="label">Amount (₹)</label>
              <input className="input" type="number" min="0" step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="120" required />
              {rate != null && <p className="muted" style={{ marginTop: 4 }}>{inr(rate)} / {unit}</p>}
            </div>
            <div style={{ width: 170 }}>
              <label className="label">Expiry (optional)</label>
              <input className="input" type="date" value={expiry} min={todayStr()} onChange={(e) => setExpiry(e.target.value)} />
            </div>
            <div style={{ width: 170 }}>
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
            <div style={{ alignSelf: "flex-end", marginBottom: rate != null ? 22 : 0 }}>
              <button className="btn" disabled={busy}>{busy ? "Saving…" : editId ? "✓ Update purchase" : "Add purchase"}</button>
            </div>
          </div>
        </form>
        <p className="muted" style={{ marginTop: 8 }}>
          Every purchase is added to 📦 Inventory automatically and counted in expenses for profit calculation.
        </p>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Purchase report</p>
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
            <input className="input" placeholder="🔍 Item name…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="f row-actions" style={{ alignSelf: "flex-end", flex: "0 0 auto" }}>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportReport} disabled={purchases.length === 0}>
              ⬇ CSV
            </button>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportPdf} disabled={purchases.length === 0}>
              🖨️ PDF
            </button>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 10, marginBottom: 0 }}>
          <b style={{ color: "var(--ink)" }}>{inr(totalAmount)}</b> total · {purchases.length} purchase{purchases.length === 1 ? "" : "s"}
        </p>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table table-cards">
          <thead>
            <tr><th>Date</th><th>Item</th><th>Category</th><th>Quantity</th><th>Rate</th><th>Amount</th><th>Expiry</th><th></th></tr>
          </thead>
          <tbody>
            {purchases.map((x) => {
              const d = tsToDate(x.date);
              const e = tsToDate(x.expiry);
              return (
                <tr key={x.id}>
                  <td className="muted" data-label="Date">{d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                  <td style={{ fontWeight: 600 }} data-label="" className="tc-title">{x.description}</td>
                  <td className="muted" data-label="Category">{x.category}</td>
                  <td data-label="Quantity">{x.qty} {x.unit || ""}</td>
                  <td className="muted" data-label="Rate">{x.ratePerUnit != null ? inr(x.ratePerUnit) + "/" + (x.unit || "u") : "—"}</td>
                  <td style={{ fontWeight: 700, color: "var(--red)" }} data-label="Amount">{inr(x.amount)}</td>
                  <td className="muted" data-label="Expiry">{e ? e.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                    <div className="row-actions">
                      <button className="btn-small" onClick={() => startEdit(x)}>Edit</button>
                      <button className="btn-ghost" onClick={() => remove(x)}>Delete</button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {purchases.length === 0 && (
              <tr><td colSpan={8} className="muted">No purchases yet — record your first purchase above.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
