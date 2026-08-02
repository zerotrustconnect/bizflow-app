"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";

export default function MenuManager() {
  const [items, setItems] = useState([]);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [variant, setVariant] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "menuItems"), orderBy("name"));
    return onSnapshot(q, (snap) =>
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  async function addItem(e) {
    e.preventDefault();
    if (!name.trim() || !price) return;
    setBusy(true);
    await addDoc(collection(db, "menuItems"), {
      name: name.trim(),
      price: Number(price),
      category: category.trim() || "Menu",
      variant: variant.trim(),
      available: true,
      createdAt: serverTimestamp(),
    });
    setName(""); setPrice(""); setVariant(""); setBusy(false);
  }

  async function changePrice(item) {
    const next = prompt(`New price for ${item.name} (₹):`, item.price);
    if (next === null) return;
    const n = Number(next);
    if (isNaN(n) || n < 0) return alert("Enter a valid price.");
    await updateDoc(doc(db, "menuItems", item.id), { price: n });
  }

  async function changeVariant(item) {
    const next = prompt(
      `Quantity / variant for ${item.name} (e.g. 500 ML, 1 L — leave empty for none):`,
      item.variant || ""
    );
    if (next === null) return;
    await updateDoc(doc(db, "menuItems", item.id), { variant: next.trim() });
  }

  async function toggle(item) {
    await updateDoc(doc(db, "menuItems", item.id), {
      available: item.available === false,
    });
  }

  async function remove(item) {
    if (confirm(`Delete "${item.name}" from the menu?`)) {
      await deleteDoc(doc(db, "menuItems", item.id));
    }
  }

  return (
    <div>
      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>Add menu item</p>
        <form onSubmit={addItem} className="row">
          <div style={{ flex: 2, minWidth: 150 }}>
            <label className="label">Item name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Masala Chai" required />
          </div>
          <div style={{ flex: 1, minWidth: 90 }}>
            <label className="label">Price (₹)</label>
            <input className="input" type="number" min="0" step="0.5" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="15" required />
          </div>
          <div style={{ flex: 1, minWidth: 130 }}>
            <label className="label">Category</label>
            <input className="input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Tea / Juice / Snacks" list="cats" />
            <datalist id="cats">
              {[...new Set(items.map((i) => i.category))].map((c) => c && <option key={c} value={c} />)}
            </datalist>
          </div>
          <div style={{ flex: 1, minWidth: 130 }}>
            <label className="label">Quantity / variant (optional)</label>
            <input className="input" value={variant} onChange={(e) => setVariant(e.target.value)} placeholder="500 ML / 1 L / 750 ML" list="vars" />
            <datalist id="vars">
              {[...new Set(items.map((i) => i.variant))].map((v) => v && <option key={v} value={v} />)}
            </datalist>
          </div>
          <div style={{ alignSelf: "flex-end" }}>
            <button className="btn" disabled={busy}>Add</button>
          </div>
        </form>
      </div>

      <p className="section-title">Menu ({items.length} items)</p>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr><th>Item</th><th>Variant</th><th>Category</th><th>Price</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td style={{ fontWeight: 600 }}>{i.name}</td>
                <td>
                  <span className="variant-tag">{i.variant || "—"}</span>{" "}
                  <button className="btn-small" onClick={() => changeVariant(i)}>Edit</button>
                </td>
                <td className="muted">{i.category}</td>
                <td>{inr(i.price)} <button className="btn-small" onClick={() => changePrice(i)}>Edit</button></td>
                <td>
                  <span className={"badge" + (i.available === false ? " off" : "")}>
                    {i.available === false ? "Hidden" : "On menu"}
                  </span>{" "}
                  <button className="btn-small" onClick={() => toggle(i)}>
                    {i.available === false ? "Show" : "Hide"}
                  </button>
                </td>
                <td><button className="btn-ghost" onClick={() => remove(i)}>Delete</button></td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={6} className="muted">No items yet — add your first item above.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
