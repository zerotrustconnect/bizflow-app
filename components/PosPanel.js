"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where,
  addDoc, updateDoc, doc, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, sortCategories, normalizePayMethod } from "@/lib/constants";
import { resolveAutoImage } from "@/lib/autoImage";

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function PosPanel({ role, shopId, defaultShopId, settings = {}, initialEdit, onEditConsumed }) {
  const [allItems, setAllItems] = useState([]);
  const [cart, setCart] = useState({});
  const [payment, setPayment] = useState("Cash");
  const [saleDate, setSaleDate] = useState(todayStr());
  const [pendingOrders, setPendingOrders] = useState([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editId, setEditId] = useState(null);
  const [imgFailed, setImgFailed] = useState({});

  // POS item filters
  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const q = query(collection(db, "menuItems"), orderBy("name"));
    return onSnapshot(q, (snap) =>
      setAllItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  useEffect(() => {
    const q = query(collection(db, "orders"), where("status", "==", "placed"));
    return onSnapshot(q, (snap) =>
      setPendingOrders(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (tsToDate(b.createdAt) || 0) - (tsToDate(a.createdAt) || 0))
      )
    );
  }, []);

  // Editing a sale started from the Sales History tab lands here.
  useEffect(() => {
    if (initialEdit) {
      startEdit(initialEdit);
      onEditConsumed && onEditConsumed();
    }
  }, [initialEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = allItems.filter((i) => matchShop(i.shopId, shopId, defaultShopId));
  const available = items.filter((i) => i.available !== false);
  const allCategories = sortCategories([...new Set(available.map((i) => i.category || "Menu"))]);

  const term = search.trim().toLowerCase();
  const shown = available.filter(
    (i) =>
      (catFilter === "all" || (i.category || "Menu") === catFilter) &&
      (!term ||
        i.name.toLowerCase().includes(term) ||
        (i.variant || "").toLowerCase().includes(term))
  );
  const shownCategories = sortCategories([...new Set(shown.map((i) => i.category || "Menu"))]);

  const lines = Object.entries(cart);
  const subtotal = lines.reduce((s, [, l]) => s + l.price * l.qty, 0);
  const tax = lines.reduce(
    (s, [, l]) => s + (l.taxEnabled ? (l.price * l.qty * (l.taxRate || 0)) / 100 : 0),
    0
  );
  const total = Math.round((subtotal + tax) * 100) / 100;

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
          taxEnabled: item.taxEnabled === true,
          taxRate: Number(item.taxRate) || 0,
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

  function startEdit(sale) {
    const c = {};
    (sale.items || []).forEach((it, idx) => {
      c[it.itemId || "line-" + idx] = {
        name: it.name,
        price: Number(it.price),
        category: it.category || "Menu",
        variant: it.variant || "",
        taxEnabled: false,
        taxRate: 0,
        qty: it.qty,
      };
    });
    setCart(c);
    setPayment(normalizePayMethod(sale.paymentMethod));
    setEditId(sale.id);
    setSaved(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null);
    setCart({});
  }

  async function acceptOrder(o) {
    // Cash: paid at the counter (or an online attempt that wasn't completed).
    // UPI: customer was shown the shop's own UPI QR (unconfirmed by design).
    // Card: Razorpay checkout, and only when payment was actually verified paid.
    const confirmedOnline = o.payMethod === "razorpay" && o.payStatus === "paid";
    const pm = confirmedOnline ? "Card" : o.payMethod === "upi" ? "UPI" : "Cash";
    await addDoc(collection(db, "sales"), {
      items: o.items || [],
      subtotal: o.subtotal || o.total || 0,
      tax: o.tax || 0,
      total: o.total || 0,
      paymentMethod: pm,
      shopId: o.shopId || null,
      fromOrder: o.orderNo || "",
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, "orders", o.id), { status: "completed" });
  }

  function orderPaymentInfo(o) {
    if (o.payMethod === "razorpay") {
      return o.payStatus === "paid"
        ? { text: "✅ Paid online (Card via Razorpay)", cls: "paid" }
        : { text: "⚠️ Online payment not completed — collect at counter", cls: "unpaid" };
    }
    if (o.payMethod === "upi") {
      return { text: "📱 UPI QR shown — confirm payment before handing over", cls: "unpaid" };
    }
    return { text: "💵 Pay at counter", cls: "counter" };
  }

  async function dismissOrder(o) {
    if (confirm("Cancel self-order #" + o.orderNo + "?")) {
      await updateDoc(doc(db, "orders", o.id), { status: "cancelled" });
    }
  }

  async function recordSale() {
    if (lines.length === 0) return;
    setBusy(true);
    const payloadItems = lines.map(([id, l]) => ({
      itemId: id,
      name: l.name,
      price: l.price,
      qty: l.qty,
      category: l.category,
      variant: l.variant,
    }));
    if (editId) {
      await updateDoc(doc(db, "sales", editId), {
        items: payloadItems,
        subtotal,
        tax: Math.round(tax * 100) / 100,
        total,
        paymentMethod: payment,
        edited: true,
      });
      setEditId(null);
    } else {
      const backdated = role === "owner" && saleDate !== todayStr();
      await addDoc(collection(db, "sales"), {
        items: payloadItems,
        subtotal,
        tax: Math.round(tax * 100) / 100,
        total,
        paymentMethod: payment,
        shopId: shopId || null,
        backdated,
        createdAt: backdated
          ? Timestamp.fromDate(new Date(saleDate + "T12:00:00"))
          : serverTimestamp(),
      });
    }
    setCart({});
    setBusy(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  const myPending = pendingOrders.filter((o) => matchShop(o.shopId, shopId, defaultShopId));

  return (
    <div>
      {myPending.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <p className="section-title" style={{ marginTop: 0 }}>🔔 Self-orders waiting ({myPending.length})</p>
          {myPending.map((o) => {
            const pay = orderPaymentInfo(o);
            return (
              <div className="pending-order" key={o.id}>
                <div>
                  <div className="row" style={{ alignItems: "center", gap: 8, marginBottom: 3 }}>
                    <b style={{ fontSize: 16 }}>#{o.orderNo}</b>
                    <span className={"order-pay-badge " + pay.cls}>{pay.text}</span>
                  </div>
                  <div>{(o.items || []).map((it) => it.name + " ×" + it.qty).join(", ")}</div>
                  <div className="muted">
                    {inr(o.total)} ·{" "}
                    {tsToDate(o.createdAt)?.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) || ""}
                  </div>
                </div>
                <div className="row">
                  <button className="btn" onClick={() => acceptOrder(o)}>✓ Done — record sale</button>
                  <button className="btn-ghost" onClick={() => dismissOrder(o)}>✕ Cancel</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="pos-layout">
        <div>
          {/* Category chips + search */}
          <div className="row" style={{ marginBottom: 12 }}>
            <input
              className="input"
              style={{ maxWidth: 240 }}
              placeholder="🔍 Search item…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="tabs" style={{ margin: "0 0 14px" }}>
            <button
              className={"tab" + (catFilter === "all" ? " active" : "")}
              onClick={() => setCatFilter("all")}
            >
              All
            </button>
            {allCategories.map((c) => (
              <button
                key={c}
                className={"tab" + (catFilter === c ? " active" : "")}
                onClick={() => setCatFilter(c)}
              >
                {c}
              </button>
            ))}
          </div>

          {available.length === 0 && (
            <div className="card muted">No in-stock items in this shop — add items in the Menu Items tab.</div>
          )}
          {shown.length === 0 && available.length > 0 && (
            <div className="card muted">No items match your filter.</div>
          )}
          {shownCategories.map((cat) => (
            <div key={cat} style={{ marginBottom: 18 }}>
              <p className="pos-cat-head">{cat}</p>
              <div className="pos-items">
                {shown
                  .filter((i) => (i.category || "Menu") === cat)
                  .map((i) => (
                    <button className="pos-item" key={i.id} onClick={() => tap(i)}>
                      {(() => {
                        const auto = resolveAutoImage(i);
                        const src = i.image || (!imgFailed[i.id] && auto.url ? auto.url : null);
                        return src ? (
                          <img
                            className="pos-thumb"
                            src={src}
                            alt=""
                            onError={() => setImgFailed((f) => ({ ...f, [i.id]: true }))}
                          />
                        ) : (
                          <span className="pos-thumb-ph">{auto.emoji}</span>
                        );
                      })()}
                      <div className="n">
                        {i.name}
                        {i.bestseller && <span className="bestseller-tag small">🔥 Best</span>}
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
          <p className="section-title" style={{ margin: "0 0 8px" }}>
            {editId ? "Editing sale" : "Current order"}
          </p>
          {editId && (
            <div className="edit-banner">
              <span>✏️ Editing a recorded sale</span>
              <button className="btn-small" onClick={cancelEdit}>Cancel</button>
            </div>
          )}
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
          {tax > 0 && (
            <>
              <div className="cart-sub"><span>Subtotal</span><span>{inr(subtotal)}</span></div>
              <div className="cart-sub"><span>Tax</span><span>{inr(tax)}</span></div>
            </>
          )}
          <div className="cart-total">
            <span>Total</span>
            <span>{inr(total)}</span>
          </div>

          <p className="label">Payment method</p>
          <div className="pay-toggle">
            <button type="button" className={"pay-btn" + (payment === "Cash" ? " active-cash" : "")} onClick={() => setPayment("Cash")}>
              💵 Cash
            </button>
            <button type="button" className={"pay-btn" + (payment === "UPI" ? " active-upi" : "")} onClick={() => setPayment("UPI")}>
              📱 UPI
            </button>
          </div>

          {role === "owner" && !editId && (
            <div style={{ marginBottom: 10 }}>
              <label className="label">Sale date (owner can backdate)</label>
              <input
                className="input"
                type="date"
                value={saleDate}
                max={todayStr()}
                onChange={(e) => setSaleDate(e.target.value)}
              />
            </div>
          )}

          <button className="btn" style={{ width: "100%" }} disabled={busy || lines.length === 0} onClick={recordSale}>
            {busy ? "Saving…" : editId ? "✓ Update sale (" + payment + ")" : "✓ Record sale (" + payment + ")"}
          </button>
          {saved && <p style={{ color: "var(--green)", marginTop: 8, fontWeight: 600 }}>Saved!</p>}
        </div>
      </div>
    </div>
  );
}
