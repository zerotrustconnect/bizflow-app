"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, query, orderBy,
  updateDoc, deleteDoc, doc, serverTimestamp, increment,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop } from "@/lib/constants";
import { confirmDialog } from "@/lib/confirmDialog";
import { promptDialog } from "@/lib/promptDialog";

export default function InventoryPanel({ shopId, defaultShopId }) {
  const [items, setItems] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, "inventory"), orderBy("name")), (snap) =>
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "expenses"), (snap) =>
      setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return () => { u1(); u2(); };
  }, []);

  const stock = items.filter((i) => matchShop(i.shopId, shopId, defaultShopId));
  const term = search.trim().toLowerCase();
  const shown = stock.filter((i) => !term || i.name.toLowerCase().includes(term));

  const { lowItems, expiringSoon, expired } = useMemo(() => {
    const lowItems = stock.filter(
      (i) => i.lowThreshold != null && Number(i.stock) <= Number(i.lowThreshold)
    );
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const soonEnd = new Date(today); soonEnd.setDate(soonEnd.getDate() + 7);
    const oldCutoff = new Date(today); oldCutoff.setDate(oldCutoff.getDate() - 60);
    const expiringSoon = [], expired = [];
    for (const x of expenses) {
      if (!matchShop(x.shopId, shopId, defaultShopId)) continue;
      const e = tsToDate(x.expiry);
      if (!e) continue;
      if (e >= today && e <= soonEnd) expiringSoon.push({ ...x, e });
      else if (e < today && e >= oldCutoff) expired.push({ ...x, e });
    }
    expiringSoon.sort((a, b) => a.e - b.e);
    expired.sort((a, b) => b.e - a.e);
    return { lowItems, expiringSoon, expired };
  }, [stock, expenses, shopId, defaultShopId]);

  const fmtD = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  async function useStock(i) {
    const n = await promptDialog(`How much ${i.name} was used?`, { title: "Use stock", placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
    if (n === null) return;
    const q = Number(n);
    if (isNaN(q) || q <= 0) return alert("Enter a valid quantity.");
    await updateDoc(doc(db, "inventory", i.id), { stock: increment(-q), updatedAt: serverTimestamp() });
  }

  async function setStock(i) {
    const n = await promptDialog(`Set current stock of ${i.name}:`, { title: "Set stock", defaultValue: i.stock, placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
    if (n === null) return;
    const q = Number(n);
    if (isNaN(q) || q < 0) return alert("Enter a valid quantity.");
    await updateDoc(doc(db, "inventory", i.id), { stock: q, updatedAt: serverTimestamp() });
  }

  async function setLevel(i) {
    const n = await promptDialog(`Alert me when ${i.name} stock is at or below:`, { title: "Set low-stock alert", defaultValue: i.lowThreshold ?? 2, placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
    if (n === null) return;
    const q = Number(n);
    if (isNaN(q) || q < 0) return alert("Enter a valid number.");
    await updateDoc(doc(db, "inventory", i.id), { lowThreshold: q });
  }

  async function remove(i) {
    if (await confirmDialog(`Remove "${i.name}" from inventory?`, { title: "Remove item?", confirmText: "Remove", danger: true })) {
      await deleteDoc(doc(db, "inventory", i.id));
    }
  }

  return (
    <div>
      {lowItems.length > 0 && (
        <div className="alert-banner alert-red">
          ⚠️ Low stock: {lowItems.map((i) => `${i.name} (${i.stock} ${i.unit || ""})`).join(", ")} — restock soon.
        </div>
      )}
      {expired.length > 0 && (
        <div className="alert-banner alert-red">
          ❌ Expired: {expired.map((x) => `${x.description} (${fmtD(x.e)})`).join(", ")} — check and discard.
        </div>
      )}
      {expiringSoon.length > 0 && (
        <div className="alert-banner alert-amber">
          ⏳ Expiring within 7 days: {expiringSoon.map((x) => `${x.description} (${fmtD(x.e)})`).join(", ")}
        </div>
      )}
      {lowItems.length === 0 && expired.length === 0 && expiringSoon.length === 0 && (
        <div className="alert-banner" style={{ background: "#ecfdf5", border: "1px solid #86efac", color: "#15803d" }}>
          ✅ All good — no low stock or expiry alerts.
        </div>
      )}

      <div className="row" style={{ margin: "16px 0" }}>
        <input className="input" style={{ maxWidth: 260 }} placeholder="🔍 Search inventory…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="muted">{stock.length} items · stock increases automatically when you log purchases with quantity in Expenses</span>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table table-cards">
          <thead>
            <tr><th>Item</th><th>Category</th><th>In stock</th><th>Alert level</th><th>Next expiry</th><th></th></tr>
          </thead>
          <tbody>
            {shown.map((i) => {
              const low = i.lowThreshold != null && Number(i.stock) <= Number(i.lowThreshold);
              const exp = tsToDate(i.nextExpiry);
              return (
                <tr key={i.id}>
                  <td style={{ fontWeight: 600 }} data-label="" className="tc-title">{i.name}</td>
                  <td className="muted" data-label="Category">{i.category}</td>
                  <td data-label="In stock">
                    <span className={"stock-badge " + (low ? "stock-low" : "stock-ok")}>
                      {Math.round(Number(i.stock) * 100) / 100} {i.unit || ""}
                    </span>
                  </td>
                  <td className="muted" data-label="Alert level">
                    <div className="row-actions">
                      <span>≤ {i.lowThreshold ?? "—"} {i.unit || ""}</span>
                      <button className="btn-small" onClick={() => setLevel(i)}>Edit</button>
                    </div>
                  </td>
                  <td className="muted" data-label="Next expiry">{exp ? fmtD(exp) : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                    <div className="row-actions">
                      <button className="btn-small" onClick={() => useStock(i)}>− Use</button>
                      <button className="btn-small" onClick={() => setStock(i)}>Set stock</button>
                      <button className="btn-ghost" onClick={() => remove(i)}>Delete</button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr><td colSpan={6} className="muted">
                No inventory yet — log a purchase with quantity &amp; unit in the Expenses tab and it will appear here.
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
