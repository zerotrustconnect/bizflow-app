"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, limit, where, getDocs,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, Timestamp, increment, setDoc, arrayUnion,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, PURCHASE_CATEGORIES, mergeCats } from "@/lib/constants";

const CATEGORIES = PURCHASE_CATEGORIES; // base list; custom ones merged in-component
const UNITS = ["kg", "g", "litre", "ml", "pcs", "pack", "dozen", "box", "bag", "bottle"];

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

export default function PurchasesPanel({ role, shopId, defaultShopId, settings = {} }) {
  const allCats = mergeCats(CATEGORIES, settings.purchaseCategories);

  async function addNewCategory() {
    const n = prompt("New purchase category name:");
    if (!n || !n.trim()) return null;
    const name = n.trim();
    await setDoc(doc(db, "settings", "app"), { purchaseCategories: arrayUnion(name) }, { merge: true });
    return name;
  }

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

  useEffect(() => {
    const q = query(collection(db, "expenses"), orderBy("date", "desc"), limit(400));
    return onSnapshot(q, (snap) =>
      setAll(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  // purchases = expense entries that carry a quantity
  const purchases = all.filter(
    (x) => x.qty && matchShop(x.shopId, shopId, defaultShopId)
  );
  const knownItems = [...new Set(all.filter((x) => x.qty).map((x) => x.description).filter(Boolean))].sort();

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
    if (confirm(`Delete purchase "${x.description}" (${inr(x.amount)})? Note: inventory stock is not reduced automatically.`)) {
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

      <p className="section-title">All purchases ({purchases.length})</p>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr><th>Date</th><th>Item</th><th>Category</th><th>Quantity</th><th>Rate</th><th>Amount</th><th>Expiry</th><th></th></tr>
          </thead>
          <tbody>
            {purchases.map((x) => {
              const d = tsToDate(x.date);
              const e = tsToDate(x.expiry);
              return (
                <tr key={x.id}>
                  <td className="muted">{d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                  <td style={{ fontWeight: 600 }}>{x.description}</td>
                  <td className="muted">{x.category}</td>
                  <td>{x.qty} {x.unit || ""}</td>
                  <td className="muted">{x.ratePerUnit != null ? inr(x.ratePerUnit) + "/" + (x.unit || "u") : "—"}</td>
                  <td style={{ fontWeight: 700, color: "var(--red)" }}>{inr(x.amount)}</td>
                  <td className="muted">{e ? e.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn-small" onClick={() => startEdit(x)}>Edit</button>{" "}
                    <button className="btn-ghost" onClick={() => remove(x)}>Delete</button>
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
