"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { collection, doc, onSnapshot, query, orderBy, addDoc, serverTimestamp } from "firebase/firestore";
import confetti from "canvas-confetti";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";
import { matchShop, sortForMenuBoard } from "@/lib/constants";
import { resolveAutoImage } from "@/lib/autoImage";

let razorpayScriptPromise = null;
function loadRazorpayScript() {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;
  razorpayScriptPromise = new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
  return razorpayScriptPromise;
}

function firePoppers() {
  const colors = ["#0f766e", "#f59e0b", "#ef4444", "#3b82f6", "#22c55e"];
  confetti({ particleCount: 90, spread: 70, startVelocity: 45, origin: { x: 0.5, y: 0.4 }, colors });
  setTimeout(() => confetti({ particleCount: 50, angle: 60, spread: 55, startVelocity: 55, origin: { x: 0, y: 0.6 }, colors }), 150);
  setTimeout(() => confetti({ particleCount: 50, angle: 120, spread: 55, startVelocity: 55, origin: { x: 1, y: 0.6 }, colors }), 150);
  setTimeout(() => confetti({ particleCount: 60, spread: 100, startVelocity: 35, origin: { x: 0.5, y: 0.3 }, colors }), 400);
}

export default function SelfOrderPage() {
  const [items, setItems] = useState([]);
  const [shops, setShops] = useState([]);
  const [settings, setSettings] = useState({});
  const [shopParam, setShopParam] = useState("");
  const [failed, setFailed] = useState({});

  const [cart, setCart] = useState({});
  const [view, setView] = useState("menu"); // menu | cart
  const [payMethod, setPayMethod] = useState("counter"); // counter | upi | razorpay
  const [confirming, setConfirming] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [payError, setPayError] = useState("");
  const [placed, setPlaced] = useState(null); // {orderNo, total, payMethod, payStatus}
  const [activeGroupKey, setActiveGroupKey] = useState(null);
  const [pickerView, setPickerView] = useState("grid"); // "grid" | "list"

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, "menuItems"), orderBy("name")), (snap) =>
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(query(collection(db, "shops"), orderBy("createdAt")), (snap) =>
      setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(doc(db, "settings", "app"), (snap) =>
      setSettings(snap.exists() ? snap.data() : {})
    );
    return () => { u1(); u2(); u3(); };
  }, []);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("shop");
    if (p) setShopParam(p);
  }, []);

  // Celebrate only a confirmed, completed online payment — not counter/QR orders
  // where we can't actually confirm money changed hands.
  useEffect(() => {
    if (placed && placed.payStatus === "paid") firePoppers();
  }, [placed]);

  const defaultShopId = shops[0]?.id || null;
  const selectedShop = shops.some((s) => s.id === shopParam) ? shopParam : defaultShopId;
  const shopName = shops.find((s) => s.id === selectedShop)?.name || "Menu";

  const visible = items.filter((i) => matchShop(i.shopId, selectedShop, defaultShopId));
  const categories = sortForMenuBoard([...new Set(visible.map((i) => i.category || "Menu"))]);

  // "All items" comes first, then every category gets its own sidebar entry.
  const navGroups = [
    { key: "__all", label: "All items", cats: categories },
    ...categories.map((c) => ({ key: c, label: c, cats: [c] })),
  ];
  const currentGroup = navGroups.find((g) => g.key === activeGroupKey) || navGroups[0] || null;

  const lines = Object.entries(cart);
  const count = lines.reduce((s, [, l]) => s + l.qty, 0);
  const subtotal = lines.reduce((s, [, l]) => s + l.price * l.qty, 0);
  const tax = lines.reduce(
    (s, [, l]) => s + (l.taxEnabled ? (l.price * l.qty * (l.taxRate || 0)) / 100 : 0),
    0
  );
  const total = Math.round((subtotal + tax) * 100) / 100;

  const upiId = (settings.upiId || "").trim();
  const canUpi = upiId.length > 3;

  function add(i) {
    setCart((c) => {
      const prev = c[i.id];
      return {
        ...c,
        [i.id]: {
          name: i.name,
          price: Number(i.price),
          category: i.category || "Menu",
          variant: i.variant || "",
          taxEnabled: i.taxEnabled === true,
          taxRate: Number(i.taxRate) || 0,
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

  async function placeOrder() {
    setPlacing(true);
    setPayError("");
    const orderNo = String(Math.floor(1000 + Math.random() * 9000));
    let orderRef;
    try {
      orderRef = await addDoc(collection(db, "orders"), {
        orderNo,
        items: lines.map(([id, l]) => ({
          itemId: id, name: l.name, price: l.price, qty: l.qty,
          category: l.category, variant: l.variant,
        })),
        subtotal,
        tax: Math.round(tax * 100) / 100,
        total,
        payMethod, // counter | upi | razorpay
        payStatus: payMethod === "razorpay" ? "pending" : "na",
        status: "placed",
        shopId: selectedShop || null,
        createdAt: serverTimestamp(),
      });
    } catch (e) {
      alert("Could not place the order. Please try again or order at the counter.");
      setPlacing(false);
      return;
    }

    if (payMethod !== "razorpay") {
      setPlaced({ orderId: orderRef.id, orderNo, total, payMethod, payStatus: "na" });
      setCart({});
      setConfirming(false);
      setPlacing(false);
      return;
    }

    // Razorpay flow: create a payment order, open checkout, verify on success.
    try {
      const res = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: total, receipt: orderNo, notes: { orderNo } }),
      });
      const data = await res.json();
      if (!res.ok || !data.id) throw new Error(data.error || "Online payment isn't available right now");

      const ok = await loadRazorpayScript();
      if (!ok || !window.Razorpay) throw new Error("Could not load the payment window");

      const rzp = new window.Razorpay({
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        order_id: data.id,
        name: shopName,
        description: "Order #" + orderNo,
        theme: { color: "#0f766e" },
        handler: async function (response) {
          try {
            const v = await fetch("/api/razorpay/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                firestoreOrderId: orderRef.id,
              }),
            });
            const vd = await v.json();
            setPlaced({ orderId: orderRef.id, orderNo, total, payMethod, payStatus: vd.verified ? "paid" : "pending" });
          } catch {
            setPlaced({ orderId: orderRef.id, orderNo, total, payMethod, payStatus: "pending" });
          }
          setCart({});
          setConfirming(false);
          setPlacing(false);
        },
        modal: {
          ondismiss: function () {
            // Payment window closed without paying — order still exists, can pay at counter.
            setPlaced({ orderId: orderRef.id, orderNo, total, payMethod, payStatus: "pending" });
            setCart({});
            setConfirming(false);
            setPlacing(false);
          },
        },
      });
      rzp.on("payment.failed", function () {
        setPlaced({ orderId: orderRef.id, orderNo, total, payMethod, payStatus: "pending" });
        setCart({});
        setConfirming(false);
        setPlacing(false);
      });
      rzp.open();
    } catch (e) {
      setPayError(e.message || "Online payment isn't available right now — you can still pay at the counter.");
      setPlaced({ orderId: orderRef.id, orderNo, total, payMethod, payStatus: "pending" });
      setCart({});
      setConfirming(false);
      setPlacing(false);
    }
  }

  const upiLink = placed && placed.payMethod === "upi" && canUpi
    ? "upi://pay?pa=" + encodeURIComponent(upiId) +
      "&pn=" + encodeURIComponent(settings.upiName || shopName) +
      "&am=" + placed.total.toFixed(2) +
      "&cu=INR&tn=" + encodeURIComponent("Order " + placed.orderNo)
    : null;
  const qrSrc = upiLink
    ? "https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=" + encodeURIComponent(upiLink)
    : null;

  // ---------- success screen ----------
  if (placed) {
    // Only a Razorpay payment that came back verified from our server ever
    // gets the celebratory "paid" treatment. The shop's own UPI QR has no
    // gateway behind it — nothing can confirm from the backend whether the
    // customer actually paid, so we never claim it's paid on their say-so.
    const paid = placed.payStatus === "paid";
    return (
      <div className="kiosk">
        <div className="card success-card">
          <p className="success-icon">{paid ? "🎉" : "✅"}</p>
          <h2 className="success-heading">{paid ? "Order placed successfully!" : "Order placed!"}</h2>
          <p className="success-sub">Your order number</p>
          <div className="order-token">#{placed.orderNo}</div>
          <p className="success-total">Total: {inr(placed.total)}</p>

          {paid ? (
            <div className="next-steps ns-paid">
              <p className="ns-title">🎉 Payment received!</p>
              <p className="ns-body">Head to the counter to collect your order — you're all set. Enjoy!</p>
            </div>
          ) : placed.payMethod === "upi" && qrSrc ? (
            <div className="next-steps ns-upi">
              <p className="ns-title">📱 Scan to pay {inr(placed.total)}</p>
              <div className="qr-box">
                <img src={qrSrc} alt="UPI payment QR" width={220} height={220} />
              </div>
              <p className="ns-body">
                Scan with GPay, PhonePe or Paytm to pay, then show this screen at the counter — our staff will
                confirm your payment and hand over order <b>#{placed.orderNo}</b>.
              </p>
            </div>
          ) : (
            <div className="next-steps ns-counter">
              <p className="ns-title">💰 Pay at the counter</p>
              <p className="ns-body">
                {payError ? payError + " " : ""}
                Please pay <b>{inr(placed.total)}</b> at the counter and mention order <b>#{placed.orderNo}</b> to
                collect your order.
              </p>
            </div>
          )}

          <button className="btn checkout-submit" style={{ marginTop: 18 }} onClick={() => { setPlaced(null); setPayError(""); setView("menu"); }}>
            Order more
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="kiosk">
      <div className="kiosk-head">
        <div className="kiosk-title">🛒 {shopName} — Self Order</div>
        <div className="row" style={{ gap: 10 }}>
          {view === "menu" && (
            <div className="inv-view-toggle" role="tablist" aria-label="Item picker view">
              <button type="button" className={"inv-view-btn" + (pickerView === "grid" ? " active" : "")} onClick={() => setPickerView("grid")} title="Grid view">▦ Grid</button>
              <button type="button" className={"inv-view-btn" + (pickerView === "list" ? " active" : "")} onClick={() => setPickerView("list")} title="List view">☰ List</button>
            </div>
          )}
          <Link href={selectedShop ? "/?shop=" + selectedShop : "/"} className="btn-small">← Back to menu board</Link>
        </div>
      </div>

      {view === "menu" && (
        <div className="kiosk-body">
          <div className="kiosk-sidebar">
            {navGroups.map((g) => (
              <button
                key={g.key}
                type="button"
                className={"kiosk-nav-btn" + (currentGroup && g.key === currentGroup.key ? " active" : "")}
                onClick={() => setActiveGroupKey(g.key)}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="kiosk-content">
            {currentGroup && currentGroup.cats.map((cat) => (
              <div key={cat} style={{ marginBottom: 18 }}>
                {currentGroup.cats.length > 1 && <p className="pos-cat-head">{cat}</p>}
                {pickerView === "grid" ? (
                  <div className="kiosk-grid">
                    {visible
                      .filter((i) => (i.category || "Menu") === cat)
                      .map((i) => {
                        const oos = i.available === false;
                        const auto = resolveAutoImage(i);
                        const src = i.image || (!failed[i.id] && auto.url ? auto.url : null);
                        const inCart = cart[i.id];
                        return (
                          <div className={"kiosk-item" + (oos ? " oos" : "")} key={i.id}>
                            {src ? (
                              <img className="kiosk-img" src={src} alt={i.name} onError={() => setFailed((f) => ({ ...f, [i.id]: true }))} />
                            ) : (
                              <div className="kiosk-img-ph">{auto.emoji}</div>
                            )}
                            <div className="body">
                              <div className="nm">{i.name}{i.variant && <span className="variant-tag"> {i.variant}</span>}</div>
                              <div className="pr">{inr(i.price)}</div>
                              <div>
                                <span className={"badge" + (oos ? " off" : "")}>{oos ? "Out of stock" : "In stock"}</span>
                              </div>
                              {oos ? (
                                <button className="kiosk-add" disabled>Unavailable</button>
                              ) : inCart ? (
                                <div className="kiosk-stepper">
                                  <button onClick={() => setQty(i.id, inCart.qty - 1)}>−</button>
                                  <b>{inCart.qty}</b>
                                  <button onClick={() => setQty(i.id, inCart.qty + 1)}>+</button>
                                </div>
                              ) : (
                                <button className="kiosk-add" onClick={() => add(i)}>+ Add</button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="pos-list">
                    {visible
                      .filter((i) => (i.category || "Menu") === cat)
                      .map((i) => {
                        const oos = i.available === false;
                        const auto = resolveAutoImage(i);
                        const src = i.image || (!failed[i.id] && auto.url ? auto.url : null);
                        const inCart = cart[i.id];
                        return (
                          <div className={"pos-list-row" + (oos ? " pos-list-row-oos" : "")} key={i.id}>
                            {src ? (
                              <img className="pos-list-thumb" src={src} alt="" onError={() => setFailed((f) => ({ ...f, [i.id]: true }))} />
                            ) : (
                              <span className="pos-list-thumb-ph">{auto.emoji}</span>
                            )}
                            <div className="pos-list-info">
                              <span className="pos-list-name">
                                {i.name}
                                {oos && <span className="oos-tag small">Out of stock</span>}
                              </span>
                              {i.variant && <span className="variant-tag">{i.variant}</span>}
                            </div>
                            <span className="pos-list-price">{inr(i.price)}</span>
                            {oos ? (
                              <button className="btn-small" disabled>Unavailable</button>
                            ) : inCart ? (
                              <div className="pos-list-qty">
                                <button type="button" className="qty-btn" onClick={() => setQty(i.id, inCart.qty - 1)}>−</button>
                                <span>{inCart.qty}</span>
                                <button type="button" className="qty-btn" onClick={() => setQty(i.id, inCart.qty + 1)}>+</button>
                              </div>
                            ) : (
                              <button type="button" className="btn-small" onClick={() => add(i)}>+ Add</button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {view === "cart" && (
        <div className="card checkout-card">
          <p className="checkout-heading">🧾 Review your order</p>
          <p className="checkout-sub">Check everything looks right, then choose how you'd like to pay.</p>
          {lines.length === 0 && <p className="muted">Your order is empty — go back and add items.</p>}
          {lines.map(([id, l]) => (
            <div className="cart-line" key={id}>
              <span style={{ flex: 1, fontWeight: 600 }}>
                {l.name}{l.variant && <span className="variant-tag"> {l.variant}</span>}
                <div className="muted" style={{ fontSize: 12 }}>{inr(l.price)} each</div>
              </span>
              <button className="qty-btn" onClick={() => setQty(id, l.qty - 1)}>−</button>
              <span>{l.qty}</span>
              <button className="qty-btn" onClick={() => setQty(id, l.qty + 1)}>+</button>
              <span style={{ width: 70, textAlign: "right", fontWeight: 700 }}>{inr(l.price * l.qty)}</span>
              <button className="btn-ghost" onClick={() => setQty(id, 0)}>✕</button>
            </div>
          ))}
          {tax > 0 && (
            <>
              <div className="cart-sub"><span>Subtotal</span><span>{inr(subtotal)}</span></div>
              <div className="cart-sub"><span>Tax</span><span>{inr(tax)}</span></div>
            </>
          )}
          <div className="cart-total"><span>Total</span><span>{inr(total)}</span></div>

          <p className="pay-heading">How would you like to pay?</p>
          <div className="pay-options">
            <button
              type="button"
              className={"pay-option cash" + (payMethod === "counter" ? " active" : "")}
              onClick={() => setPayMethod("counter")}
            >
              <span className="po-icon">💵</span>
              <span className="po-text">
                <span className="po-title">Pay at counter</span>
                <span className="po-sub">Cash — pay when you collect your order</span>
              </span>
            </button>
            {canUpi && (
              <button
                type="button"
                className={"pay-option upi" + (payMethod === "upi" ? " active" : "")}
                onClick={() => setPayMethod("upi")}
              >
                <span className="po-icon">📱</span>
                <span className="po-text">
                  <span className="po-title">Scan & pay</span>
                  <span className="po-sub">UPI QR code — pay from any UPI app</span>
                </span>
              </button>
            )}
            <button
              type="button"
              className={"pay-option card" + (payMethod === "razorpay" ? " active" : "")}
              onClick={() => setPayMethod("razorpay")}
            >
              <span className="po-icon">⚡</span>
              <span className="po-text">
                <span className="po-title">Pay online now</span>
                <span className="po-sub">Card, UPI or wallet via Razorpay</span>
              </span>
            </button>
          </div>

          <button className="btn checkout-submit" disabled={lines.length === 0} onClick={() => setConfirming(true)}>
            ✅ Confirm & place order — {inr(total)}
          </button>
          <button className="link-btn checkout-back" onClick={() => setView("menu")}>
            ← Add more items
          </button>
        </div>
      )}

      {/* bottom cart bar */}
      {view === "menu" && count > 0 && (
        <div className="cart-bar">
          <span style={{ fontWeight: 700 }}>{count} item{count > 1 ? "s" : ""} · {inr(total)}</span>
          <button className="btn" onClick={() => setView("cart")}>View order →</button>
        </div>
      )}

      {/* confirmation overlay */}
      {confirming && (
        <div className="kiosk-overlay" onClick={() => !placing && setConfirming(false)}>
          <div className="kiosk-modal" onClick={(e) => e.stopPropagation()}>
            <p className="confirm-heading">Confirm your order</p>
            {lines.map(([id, l]) => (
              <div className="order-line" key={id}>
                <span>{l.name}{l.variant ? " " + l.variant : ""} × {l.qty}</span>
                <b>{inr(l.price * l.qty)}</b>
              </div>
            ))}
            {tax > 0 && <div className="order-line"><span>Tax</span><b>{inr(tax)}</b></div>}
            <div className="order-line" style={{ fontSize: 20, borderBottom: "none" }}>
              <b>Total</b><b>{inr(total)}</b>
            </div>
            <p className="confirm-payment-label">Payment method</p>
            <div className={"confirm-payment-chip " + (payMethod === "razorpay" ? "card" : payMethod === "upi" ? "upi" : "cash")}>
              {payMethod === "razorpay" ? "⚡ Razorpay — card / UPI / wallet" : payMethod === "upi" ? "📱 UPI QR — scan after placing" : "💵 Pay at counter"}
            </div>
            <button className="btn checkout-submit" disabled={placing} onClick={placeOrder}>
              {placing ? "Placing…" : "✓ Confirm & place order"}
            </button>
            <button className="link-btn checkout-back" disabled={placing} onClick={() => setConfirming(false)}>
              ← Go back
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
