"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { collection, doc, onSnapshot, query, orderBy, addDoc, updateDoc, serverTimestamp } from "firebase/firestore";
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

  // Categories with very few items get clubbed into one "More items" nav entry
  // instead of cluttering the sidebar with near-empty sections.
  const CLUB_THRESHOLD = 3;
  const catCounts = {};
  for (const c of categories) {
    catCounts[c] = visible.filter((i) => (i.category || "Menu") === c).length;
  }
  const bigCats = categories.filter((c) => catCounts[c] >= CLUB_THRESHOLD);
  const smallCats = categories.filter((c) => catCounts[c] < CLUB_THRESHOLD);
  const navGroups = bigCats.map((c) => ({ key: c, label: c, cats: [c] }));
  if (smallCats.length) {
    navGroups.push({
      key: "__more",
      label: smallCats.length <= 2 ? smallCats.join(" & ") : "More items",
      cats: smallCats,
    });
  }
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
      setPlaced({ orderNo, total, payMethod, payStatus: "na" });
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
            setPlaced({ orderNo, total, payMethod, payStatus: vd.verified ? "paid" : "pending" });
          } catch {
            setPlaced({ orderNo, total, payMethod, payStatus: "pending" });
          }
          setCart({});
          setConfirming(false);
          setPlacing(false);
        },
        modal: {
          ondismiss: function () {
            // Payment window closed without paying — order still exists, can pay at counter.
            setPlaced({ orderNo, total, payMethod, payStatus: "pending" });
            setCart({});
            setConfirming(false);
            setPlacing(false);
          },
        },
      });
      rzp.on("payment.failed", function () {
        setPlaced({ orderNo, total, payMethod, payStatus: "pending" });
        setCart({});
        setConfirming(false);
        setPlacing(false);
      });
      rzp.open();
    } catch (e) {
      setPayError(e.message || "Online payment isn't available right now — you can still pay at the counter.");
      setPlaced({ orderNo, total, payMethod, payStatus: "pending" });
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
    const paid = placed.payStatus === "paid";
    return (
      <div className="kiosk">
        <div className="card" style={{ maxWidth: 480, margin: "40px auto", textAlign: "center" }}>
          <p style={{ fontSize: 50, margin: 0 }}>{paid ? "🎉" : "✅"}</p>
          <h2 style={{ margin: "6px 0" }}>{paid ? "Order placed successfully!" : "Order placed!"}</h2>
          <p className="muted">Your order number</p>
          <div className="order-token">#{placed.orderNo}</div>
          <p style={{ fontWeight: 700, fontSize: 20 }}>Total: {inr(placed.total)}</p>
          {paid ? (
            <p style={{ color: "#16a34a", fontWeight: 700, fontSize: 17 }}>
              Payment received. Collect your order and enjoy! 🎉
            </p>
          ) : placed.payMethod === "upi" && qrSrc ? (
            <div className="qr-box">
              <img src={qrSrc} alt="UPI payment QR" width={260} height={260} />
              <p className="muted" style={{ marginTop: 10 }}>
                Scan with GPay / PhonePe / Paytm to pay {inr(placed.total)}, then collect at the counter with order #{placed.orderNo}.
              </p>
            </div>
          ) : payError ? (
            <p className="muted">{payError} Please pay {inr(placed.total)} at the counter and mention order #{placed.orderNo}.</p>
          ) : (
            <p className="muted">Please pay {inr(placed.total)} at the counter and mention order #{placed.orderNo}.</p>
          )}
          <button className="btn" style={{ marginTop: 14 }} onClick={() => { setPlaced(null); setPayError(""); setView("menu"); }}>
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
        <Link href={selectedShop ? "/?shop=" + selectedShop : "/"} className="btn-small">← Back to menu board</Link>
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
              </div>
            ))}
          </div>
        </div>
      )}

      {view === "cart" && (
        <div className="card" style={{ maxWidth: 560, margin: "0 auto" }}>
          <p className="section-title" style={{ marginTop: 0 }}>Place your order</p>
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

          <p className="label">How would you like to pay?</p>
          <div className="pay-toggle">
            <button type="button" className={"pay-btn" + (payMethod === "counter" ? " active-cash" : "")} onClick={() => setPayMethod("counter")}>
              💵 Pay at counter
            </button>
            {canUpi && (
              <button type="button" className={"pay-btn" + (payMethod === "upi" ? " active-gpay" : "")} onClick={() => setPayMethod("upi")}>
                📱 UPI QR
              </button>
            )}
            <button type="button" className={"pay-btn" + (payMethod === "razorpay" ? " active-gpay" : "")} onClick={() => setPayMethod("razorpay")}>
              ⚡ Razorpay
            </button>
          </div>

          <button className="btn" style={{ width: "100%" }} disabled={lines.length === 0} onClick={() => setConfirming(true)}>
            Place your order →
          </button>
          <button className="btn-small" style={{ width: "100%", marginTop: 8 }} onClick={() => setView("menu")}>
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
            <p className="section-title" style={{ marginTop: 0 }}>Confirm your order</p>
            {lines.map(([id, l]) => (
              <div className="order-line" key={id}>
                <span>{l.name}{l.variant ? " " + l.variant : ""} × {l.qty}</span>
                <b>{inr(l.price * l.qty)}</b>
              </div>
            ))}
            {tax > 0 && <div className="order-line"><span>Tax</span><b>{inr(tax)}</b></div>}
            <div className="order-line" style={{ fontSize: 19, borderBottom: "none" }}>
              <b>Total</b><b>{inr(total)}</b>
            </div>
            <p className="muted">
              Payment: {
                payMethod === "razorpay" ? "⚡ Razorpay (UPI / card / wallet)"
                : payMethod === "upi" ? "📱 UPI QR (scan after placing)"
                : "💵 Pay at counter"
              }
            </p>
            <button className="btn" style={{ width: "100%" }} disabled={placing} onClick={placeOrder}>
              {placing ? "Placing…" : "✓ Confirm & place order"}
            </button>
            <button className="btn-small" style={{ width: "100%", marginTop: 8 }} disabled={placing} onClick={() => setConfirming(false)}>
              Go back
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
