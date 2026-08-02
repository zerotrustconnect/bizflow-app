"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where, limit,
  addDoc, deleteDoc, doc, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";

export default function PosPanel() {
  const [items, setItems] = useState([]);
  const [cart, setCart] = useState({}); // itemId -> {name, price, qty, category, variant}
  const [payment, setPayment] = useState("Cash");
  const [recent, setRecent] = useState([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "menuItems"), orderBy("name"));
    return onSnapshot(q, (snap) =>
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  // Today's sales
  useEffect(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const q = query(
      collection(db, "sales"),
      where("createdAt", ">=", Timestamp.fromDate(start)),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    return onSnapshot(q, (snap) =>
      setRecent(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  const available = items.filter((i) => i.available !== false);
  const categories = [...new Set(available.map((i) => i.category || "Menu"))].sort();
  const lines = Object.entries(cart);
  const total = lines.reduce((s, [, l]) => s + l.price * l.qty, 0);

  const cashTotal = recent
    .filter((r) => (r.paymentMethod || "Cash") === "Cash")
    .reduce((s, r) => s + (r.total || 0), 0);
  const gpayTotal = recent
    .filter((r) => r.paymentMethod === "GPay")
    .reduce((s, r) => s + (r.total || 0), 0);

  function tap(item) {
    setSaved(false);
    setCart((c) => {
      const prev = c[item.id];
      return {
        ...c,
        [item.id]: {
          name: item.name,
          price: Number(item.price),
          category: item.category || "Menu",
          variant: item.variant || "",
          qty: prev ? prev.qty + 1 : 1,
        },
      };
    });
  }

  function setQty(id, qty) {
    setCart((c) => {
      if (qty <= 0) {
        const { [id]: _, ...rest } = c;
        return rest;
      }
      return { ...c, [id]: { ...c[id], qty } };
    });
  }

  async function recordSale() {
    if (lines.length === 0) return;
    setBusy(true);
    await addDoc(collection(db, "sales"), {
      items: lines.map(([id, l]) => ({
        itemId: id,
        name: l.name,
        price: l.price,
        qty: l.qty,
        category: l.category,
        variant: l.variant,
      })),
      total,
      paymentMethod: payment,
      createdAt: serverTimestamp(),
    });
    setCart({});
    setBusy(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  async function removeSale(sale) {
    if (confirm(`Delete this sale of ${inr(sale.total)}?`)) {
      await deleteDoc(doc(db, "sales", sale.id));
    }
  }

  return (
    <div>
      <div className="pos-layout">
        <div>
          {available.length === 0 && (
            <div className="card muted">Add menu items first (Menu Items tab) — then tap them here to record sales.</div>
          )}
          {categories.map((cat) => (
            <div key={cat} style={{ marginBottom: 18 }}>
              <p className="label" style={{ fontSize: 14 }}>{cat}</p>
              <div className="pos-items">
                {available
                  .filter((i) => (i.category || "Menu") === cat)
                  .map((i) => (
                    <button className="pos-item" key={i.id} onClick={() => tap(i)}>
                      <div className="n">
                        {i.name}
                        {i.variant && <div className="variant-tag">{i.variant}</div>}
                      </div>
                      <div className="p">{inr(i.price)}</div>
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          <p className="section-title" style={{ margin: "0 0 8px" }}>Current order</p>
          {lines.length === 0 && <p className="muted">Tap items to add them.</p>}
          {lines.map(([id, l]) => (
            <div className="cart-line" key={id}>
              <span style={{ flex: 1, fontWeight: 600 }}>
                {l.name}
                {l.variant && <span className="variant-tag"> {l.variant}</span>}
              </span>
              <button className="qty-btn" onClick={() => setQty(id, l.qty - 1)}>−</button>
              <span>{l.qty}</span>
              <button className="qty-btn" onClick={() => setQty(id, l.qty + 1)}>+</button>
              <span style={{ width: 70, textAlign: "right" }}>{inr(l.price * l.qty)}</span>
            </div>
          ))}
          <div className="cart-total">
            <span>Total</span>
            <span>{inr(total)}</span>
          </div>

          <p className="label">Payment method</p>
          <div className="pay-toggle">
            <button
              type="button"
              className={"pay-btn" + (payment === "Cash" ? " active-cash" : "")}
              onClick={() => setPayment("Cash")}
            >
              💵 Cash
            </button>
            <button
              type="button"
              className={"pay-btn" + (payment === "GPay" ? " active-gpay" : "")}
              onClick={() => setPayment("GPay")}
            >
              📱 GPay
            </button>
          </div>

          <button className="btn" style={{ width: "100%" }} disabled={busy || lines.length === 0} onClick={recordSale}>
            {busy ? "Saving…" : "✓ Record sale (" + payment + ")"}
          </button>
          {saved && <p style={{ color: "var(--green)", marginTop: 8, fontWeight: 600 }}>Sale recorded!</p>}
        </div>
      </div>

      <p className="section-title">
        Today — {recent.length} orders · 💵 Cash {inr(cashTotal)} · 📱 GPay {inr(gpayTotal)} · Total {inr(cashTotal + gpayTotal)}
      </p>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr><th>Time</th><th>Items</th><th>Payment</th><th>Total</th><th></th></tr>
          </thead>
          <tbody>
            {recent.map((s) => {
              const d = tsToDate(s.createdAt);
              const pm = s.paymentMethod || "Cash";
              return (
                <tr key={s.id}>
                  <td className="muted">
                    {d ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—"}
                  </td>
                  <td>
                    {(s.items || [])
                      .map((it) => it.name + (it.variant ? " " + it.variant : "") + " ×" + it.qty)
                      .join(", ")}
                  </td>
                  <td>
                    <span className={"pay-badge " + (pm === "GPay" ? "gpay" : "cash")}>{pm}</span>
                  </td>
                  <td style={{ fontWeight: 700 }}>{inr(s.total)}</td>
                  <td><button className="btn-ghost" onClick={() => removeSale(s)}>Delete</button></td>
                </tr>
              );
            })}
            {recent.length === 0 && (
              <tr><td colSpan={5} className="muted">No sales recorded today yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
