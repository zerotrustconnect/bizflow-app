"use client";

import { useEffect, useRef, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where,
  addDoc, updateDoc, doc, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, sortCategories, normalizePayMethod } from "@/lib/constants";
import { resolveAutoImage } from "@/lib/autoImage";
import { confirmDialog } from "@/lib/confirmDialog";
import { saleSuccessMessage, crossedThousandMilestone } from "@/lib/saleMessages";
import { playChime } from "@/lib/chime";

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// AdminPage only renders PosPanel while the "New Sale" tab is active
// ({activeTab === "pos" && <PosPanel .../>}), so switching to another tab
// unmounts it — plain useState would lose whatever was in the cart.
// Stashing the in-progress sale in sessionStorage and restoring it on mount
// means the cart survives a tab switch (and an accidental page refresh),
// but still clears itself once the browser tab is closed.
const POS_DRAFT_KEY = "bizflow-pos-draft";

function loadPosDraft() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(POS_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function PosPanel({ role, shopId, defaultShopId, settings = {}, initialEdit, onEditConsumed }) {
  const [allItems, setAllItems] = useState([]);
  const [draft] = useState(loadPosDraft);
  const [cart, setCart] = useState(() => draft?.cart || {});
  const [payment, setPayment] = useState(() => draft?.payment || "Cash");
  const [saleDate, setSaleDate] = useState(() => draft?.saleDate || todayStr());
  const [pendingOrders, setPendingOrders] = useState([]);
  const [busy, setBusy] = useState(false);
  // "saved" (everyday toast) and "celebration" (₹1,000-mark modal) are two
  // deliberately different tiers of post-sale feedback — see recordSale().
  const [saved, setSaved] = useState(null);
  const [celebration, setCelebration] = useState(null);
  const savedTimer = useRef(null);
  const celebrationTimer = useRef(null);
  const feedbackRef = useRef(null);
  const cartCardRef = useRef(null);

  function scrollToCart() {
    cartCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const [editId, setEditId] = useState(() => draft?.editId || null);
  const [imgFailed, setImgFailed] = useState({});

  // Keep the draft in sync so a tab switch (or accidental refresh) mid-sale
  // doesn't lose what's already been added.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      sessionStorage.setItem(
        POS_DRAFT_KEY,
        JSON.stringify({ cart, payment, saleDate, editId })
      );
    } catch {
      /* storage full/unavailable — not worth blocking the sale over */
    }
  }, [cart, payment, saleDate, editId]);

  // Both pieces of feedback stay up for 20 seconds (so the person
  // recording sales actually notices them) but can be dismissed early.
  function showSavedToast(feedback) {
    if (savedTimer.current) clearTimeout(savedTimer.current);
    setSaved(feedback);
    playChime();
    savedTimer.current = setTimeout(() => setSaved(null), 20000);
  }
  function dismissSaved() {
    if (savedTimer.current) clearTimeout(savedTimer.current);
    setSaved(null);
  }
  function showCelebration(amount) {
    if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
    setCelebration(amount);
    celebrationTimer.current = setTimeout(() => setCelebration(null), 20000);
  }
  function dismissCelebration() {
    if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
    setCelebration(null);
  }
  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current);
      if (celebrationTimer.current) clearTimeout(celebrationTimer.current);
    },
    []
  );

  // On mobile/tablet the Current Order card (and this message inside it)
  // can sit below the fold behind the item picker — bring it into view the
  // moment a confirmation appears instead of leaving the person to scroll
  // down and find it themselves. block:"nearest" only scrolls if it isn't
  // already visible, so this is a no-op on desktop where it's in view.
  useEffect(() => {
    if ((saved || celebration) && feedbackRef.current) {
      feedbackRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [saved, celebration]);

  // POS item filters
  const [activeGroupKey, setActiveGroupKey] = useState("all");
  const [search, setSearch] = useState("");
  const [posView, setPosView] = useState("grid"); // "grid" | "list" — item picker display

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

  // Just for the "Completed Today" quick-stat — today's sales, so we can
  // count how many came from a self-order (fromOrder is set).
  const [todaySales, setTodaySales] = useState([]);
  useEffect(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const q = query(collection(db, "sales"), where("createdAt", ">=", Timestamp.fromDate(start)));
    return onSnapshot(q, (snap) => setTodaySales(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
  }, []);

  // Editing a sale started from the Sales History tab lands here.
  useEffect(() => {
    if (initialEdit) {
      startEdit(initialEdit);
      onEditConsumed && onEditConsumed();
    }
  }, [initialEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = allItems.filter((i) => matchShop(i.shopId, shopId, defaultShopId));
  // Out-of-stock items stay visible (greyed out, not tappable) instead of
  // disappearing — so the person selling knows an item exists but can't be
  // sold right now, rather than wondering why it's missing. Sorted to the
  // end of each category, same as the customer-facing menu board.
  const pickerItems = [...items].sort((a, b) => (a.available === false ? 1 : 0) - (b.available === false ? 1 : 0));
  const allCategories = sortCategories([...new Set(items.map((i) => i.category || "Menu"))]);

  // "All items" first, then every category gets its own sidebar entry.
  const navGroups = [
    { key: "all", label: "All items", cats: allCategories },
    ...allCategories.map((c) => ({ key: c, label: c, cats: [c] })),
  ];
  const currentGroup = navGroups.find((g) => g.key === activeGroupKey) || navGroups[0] || null;
  const groupCats = currentGroup ? currentGroup.cats : allCategories;

  const term = search.trim().toLowerCase();
  const shown = pickerItems.filter(
    (i) =>
      groupCats.includes(i.category || "Menu") &&
      (!term ||
        i.name.toLowerCase().includes(term) ||
        (i.variant || "").toLowerCase().includes(term))
  );
  const shownCategories = groupCats.filter((c) =>
    shown.some((i) => (i.category || "Menu") === c)
  );

  const lines = Object.entries(cart);
  const subtotal = lines.reduce((s, [, l]) => s + l.price * l.qty, 0);
  const tax = lines.reduce(
    (s, [, l]) => s + (l.taxEnabled ? (l.price * l.qty * (l.taxRate || 0)) / 100 : 0),
    0
  );
  const total = Math.round((subtotal + tax) * 100) / 100;

  function tap(item) {
    if (item.available === false) return;
    dismissSaved();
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

  // Shared between Grid and List views so the picture/emoji fallback logic
  // only lives in one place.
  function ItemThumb({ i, className, phClassName }) {
    const auto = resolveAutoImage(i);
    const src = i.image || (!imgFailed[i.id] && auto.url ? auto.url : null);
    return src ? (
      <img
        className={className}
        src={src}
        alt=""
        onError={() => setImgFailed((f) => ({ ...f, [i.id]: true }))}
      />
    ) : (
      <span className={phClassName}>{auto.emoji}</span>
    );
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
    dismissSaved();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null);
    setCart({});
  }

  async function clearOrder() {
    if (lines.length === 0) return;
    if (await confirmDialog("Clear the current order?", { title: "Clear order?", confirmText: "Clear", danger: true })) {
      setCart({});
      setPayment("Cash");
      setSaleDate(todayStr());
      setEditId(null);
    }
  }

  // Shared by every path that just recorded a same-day, non-edit sale
  // (manual "Record sale" and accepting an online/self-order) — computed
  // from todaySales as it stood *before* this sale (the listener hasn't
  // caught up to this write yet), so this sale's own count/total is added
  // in explicitly. A ₹1,000 running-total milestone gets the bigger
  // celebration; everything else (first sale, 5th/10th, end-of-day, or a
  // normal sale) gets the everyday toast.
  function announceSaleRecorded(saleTotal) {
    const shopSalesToday = todaySales.filter((s) => matchShop(s.shopId, shopId, defaultShopId));
    const previousTotal = shopSalesToday.reduce((s, x) => s + (x.total || 0), 0);
    const totalToday = previousTotal + saleTotal;
    const milestone = crossedThousandMilestone({ previousTotal, totalToday });
    if (milestone) {
      showCelebration(milestone);
    } else {
      showSavedToast(saleSuccessMessage({ count: shopSalesToday.length + 1 }));
    }
  }

  async function acceptOrder(o) {
    // Cash: paid at the counter (or an online attempt that wasn't completed).
    // UPI: customer was shown the shop's own UPI QR (unconfirmed by design).
    // Card: Razorpay checkout, and only when payment was actually verified paid.
    const confirmedOnline = o.payMethod === "razorpay" && o.payStatus === "paid";
    const pm = confirmedOnline ? "Card" : o.payMethod === "upi" ? "UPI" : "Cash";
    const total = o.total || 0;
    await addDoc(collection(db, "sales"), {
      items: o.items || [],
      subtotal: o.subtotal || total,
      tax: o.tax || 0,
      total,
      paymentMethod: pm,
      shopId: o.shopId || null,
      fromOrder: o.orderNo || "",
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, "orders", o.id), { status: "completed" });
    announceSaleRecorded(total);
  }

  // cls drives the badge/border color: yellow = pending, green = completed, red = failed.
  function orderPaymentInfo(o) {
    if (o.payMethod === "razorpay") {
      return o.payStatus === "paid"
        ? { text: "Paid online via Razorpay", icon: "✅", cls: "completed" }
        : { text: "Online payment didn't go through — collect cash", icon: "⚠️", cls: "failed" };
    }
    if (o.payMethod === "upi") {
      return { text: "Paying by UPI — please verify before handing over", icon: "📱", cls: "pending" };
    }
    return { text: "Pay at counter", icon: "💵", cls: "pending" };
  }

  function timeAgoLabel(d) {
    if (!d) return "";
    const mins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return mins + " min ago";
    return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  }

  async function dismissOrder(o) {
    if (await confirmDialog("Cancel self-order #" + o.orderNo + "?", { title: "Cancel order?", confirmText: "Cancel order", danger: true })) {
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
    const wasEdit = !!editId;
    let backdated = false;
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
      backdated = role === "owner" && saleDate !== todayStr();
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

    if (wasEdit) {
      showSavedToast({ message: "Sale updated.", emoji: "✅" });
    } else if (backdated) {
      showSavedToast({ message: `Sale recorded for ${saleDate}.`, emoji: "🗓️" });
    } else {
      announceSaleRecorded(total);
    }
  }

  const myPending = pendingOrders.filter((o) => matchShop(o.shopId, shopId, defaultShopId));
  const awaitingUpi = myPending.filter((o) => o.payMethod === "upi").length;
  const paymentFailed = myPending.filter((o) => o.payMethod === "razorpay" && o.payStatus !== "paid").length;
  const completedToday = todaySales.filter(
    (s) => s.fromOrder && matchShop(s.shopId, shopId, defaultShopId)
  ).length;

  return (
    <div>
      {myPending.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div className="waiting-banner">
            <span className="waiting-bell">🔔</span>
            <span className="waiting-title">Self-orders waiting</span>
            <span className="waiting-count">{myPending.length}</span>
          </div>

          <div className="order-stats-row">
            <div className="order-stat-chip amber">
              <span>⏳ Awaiting UPI Verification</span>
              <b>{awaitingUpi}</b>
            </div>
            <div className="order-stat-chip red">
              <span>⚠️ Payment Failed</span>
              <b>{paymentFailed}</b>
            </div>
            <div className="order-stat-chip green">
              <span>✓ Completed Today</span>
              <b>{completedToday}</b>
            </div>
          </div>

          {myPending.map((o) => {
            const pay = orderPaymentInfo(o);
            return (
              <div className={"pending-order " + pay.cls} key={o.id}>
                <div className="ot-main">
                  <div className="ot-top">
                    <span className="ot-number">#{o.orderNo}</span>
                    <span className="muted">🕐 {timeAgoLabel(tsToDate(o.createdAt))}</span>
                  </div>
                  <span className={"order-pay-badge " + pay.cls}>
                    <span className="opb-dot" />{pay.text}
                  </span>
                  <div className="ot-items">
                    {(o.items || []).map((it, idx) => (
                      <span className="ot-item" key={idx}>
                        {it.name} <b>×{it.qty}</b>{idx < (o.items || []).length - 1 ? "," : ""}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="ot-side">
                  <span className="ot-amount">{inr(o.total)}</span>
                  <div className="row">
                    <button className="btn" onClick={() => acceptOrder(o)}>Complete ✓</button>
                    <button className="btn-ghost" onClick={() => dismissOrder(o)}>Cancel</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="pos-layout">
        <div className="pos-picker-col">
          {/* Search */}
          <div className="row" style={{ marginBottom: 12, flexShrink: 0 }}>
            <input
              className="input"
              style={{ maxWidth: 280 }}
              placeholder="🔍 Search item…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="inv-view-toggle" role="tablist" aria-label="Item picker view">
              <button type="button" className={"inv-view-btn" + (posView === "grid" ? " active" : "")} onClick={() => setPosView("grid")} title="Grid view">▦ Grid</button>
              <button type="button" className={"inv-view-btn" + (posView === "list" ? " active" : "")} onClick={() => setPosView("list")} title="List view">☰ List</button>
            </div>
          </div>

          {items.length === 0 && (
            <div className="card muted">No items in this shop yet — add items in the Menu Items tab.</div>
          )}
          {items.length > 0 && (
            <div className="kiosk-body pos-picker">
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
                {shown.length === 0 && (
                  <div className="card muted">No items match your filter.</div>
                )}
                {shownCategories.map((cat) => (
                  <div key={cat} style={{ marginBottom: 18 }}>
                    {shownCategories.length > 1 && <p className="pos-cat-head">{cat}</p>}
                    {posView === "grid" ? (
                      <div className="pos-items">
                        {shown
                          .filter((i) => (i.category || "Menu") === cat)
                          .map((i) => {
                            const oos = i.available === false;
                            return (
                              <button
                                className={"pos-item" + (oos ? " pos-item-oos" : "")}
                                key={i.id}
                                disabled={oos}
                                onClick={() => tap(i)}
                              >
                                <ItemThumb i={i} className="pos-thumb" phClassName="pos-thumb-ph" />
                                <div className="n">
                                  {i.name}
                                  {oos && <span className="oos-tag small">Out of stock</span>}
                                </div>
                                <div className="p">{inr(i.price)}</div>
                              </button>
                            );
                          })}
                      </div>
                    ) : (
                      <div className="pos-list">
                        {shown
                          .filter((i) => (i.category || "Menu") === cat)
                          .map((i) => {
                            const oos = i.available === false;
                            const inCart = cart[i.id]?.qty || 0;
                            return (
                              <div className={"pos-list-row" + (oos ? " pos-list-row-oos" : "")} key={i.id}>
                                <ItemThumb i={i} className="pos-list-thumb" phClassName="pos-list-thumb-ph" />
                                <div className="pos-list-info">
                                  <span className="pos-list-name">
                                    {i.name}
                                    {oos && <span className="oos-tag small">Out of stock</span>}
                                  </span>
                                </div>
                                <span className="pos-list-price">{inr(i.price)}</span>
                                {inCart > 0 ? (
                                  <div className="pos-list-qty">
                                    <button type="button" className="qty-btn" onClick={() => setQty(i.id, inCart - 1)}>−</button>
                                    <span>{inCart}</span>
                                    <button type="button" className="qty-btn" onClick={() => setQty(i.id, inCart + 1)}>+</button>
                                  </div>
                                ) : (
                                  <button type="button" className="btn-small" disabled={oos} onClick={() => tap(i)}>+ Add</button>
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
        </div>

        <div className="card pos-cart-card" ref={cartCardRef}>
          <p className="section-title" style={{ margin: "0 0 8px" }}>
            {editId ? "Editing sale" : "Current order"}
          </p>
          {editId && (
            <div className="edit-banner">
              <span>✏️ Editing a recorded sale</span>
              <button className="btn-small" onClick={cancelEdit}>Cancel</button>
            </div>
          )}
          <div className="pos-cart-scroll">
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
          </div>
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

          <div className="row" style={{ justifyContent: "space-between", margin: 0 }}>
            <p className="label" style={{ margin: 0 }}>Payment method</p>
            {!(role === "owner" && !editId) && (
              <button type="button" className="link-btn" disabled={lines.length === 0} onClick={clearOrder}>
                Clear order
              </button>
            )}
          </div>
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
              <div className="row" style={{ justifyContent: "space-between", margin: 0 }}>
                <label className="label" style={{ margin: 0 }}>Sale date (owner can backdate)</label>
                <button type="button" className="link-btn" disabled={lines.length === 0} onClick={clearOrder}>
                  Clear order
                </button>
              </div>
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

          <div ref={feedbackRef}>
            {saved && (
              <div className="sale-feedback" role="status">
                <div className="sale-feedback-head">
                  <p className="sale-feedback-msg">
                    <span className="sale-feedback-emoji">{saved.emoji}</span> {saved.message}
                  </p>
                  <button type="button" className="sale-feedback-close" aria-label="Dismiss" onClick={dismissSaved}>
                    ✕
                  </button>
                </div>
              </div>
            )}

            {celebration && (
              <div className="milestone-feedback" role="status">
                <button
                  type="button"
                  className="sale-feedback-close milestone-feedback-close"
                  aria-label="Dismiss"
                  onClick={dismissCelebration}
                >
                  ✕
                </button>
                <div className="milestone-emoji-row">🎉 🥳 🎉</div>
                <h2 className="milestone-heading">AMAZING!</h2>
                <p className="milestone-amount">
                  Today's sales reached <b>{inr(celebration)}</b>! 🔥
                </p>
                <p className="milestone-sub">You're doing fantastic! Keep up the great work!</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile/tablet only (see CSS): the Current Order card sits below the
          full item grid, which made it easy to lose track of what's already
          in the cart while browsing. This mini bar stays pinned above the
          bottom nav whenever there's something in the cart — tap it to jump
          straight to the cart, or tap "Record sale" to record without
          scrolling at all. Desktop already shows the cart in the sidebar at
          all times, so the bar is hidden there. */}
      {lines.length > 0 && (
        <button type="button" className="mini-cart-bar" onClick={scrollToCart}>
          <span className="mini-cart-info">
            <span className="mini-cart-count">{lines.reduce((s, [, l]) => s + l.qty, 0)} item{lines.reduce((s, [, l]) => s + l.qty, 0) === 1 ? "" : "s"}</span>
            <span className="mini-cart-total">{inr(total)}</span>
          </span>
          <span
            className="mini-cart-action"
            onClick={(e) => { e.stopPropagation(); if (!busy) recordSale(); }}
          >
            {busy ? "Saving…" : "Record sale ›"}
          </span>
        </button>
      )}
    </div>
  );
}
