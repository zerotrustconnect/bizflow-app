"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where, limit,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, sortCategories } from "@/lib/constants";
import { resolveAutoImage } from "@/lib/autoImage";

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function PosPanel({ role, shopId, defaultShopId, settings = {} }) {
  const canSeeTotals = role === "owner" || settings.shopkeeperSeesTotals === true;
  const [allItems, setAllItems] = useState([]);
  const [cart, setCart] = useState({});
  const [payment, setPayment] = useState("Cash");
  const [saleDate, setSaleDate] = useState(todayStr());
  const [recent, setRecent] = useState([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editId, setEditId] = useState(null);
  const [imgFailed, setImgFailed] = useState({});
  const [listDate, setListDate] = useState(todayStr()); // owner can browse past days

  // POS item filters
  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");

  // Today's sales table filters
  const [payFilter, setPayFilter] = useState("all");
  const [saleSearch, setSaleSearch] = useState("");

  useEffect(() => {
    const q = query(collection(db, "menuItems"), orderBy("name"));
    return onSnapshot(q, (snap) =>
      setAllItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  useEffect(() => {
    const day = role === "owner" ? listDate : todayStr();
    const start = new Date(day + "T00:00:00");
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const q = query(
      collection(db, "sales"),
      where("createdAt", ">=", Timestamp.fromDate(start)),
      where("createdAt", "<", Timestamp.fromDate(end)),
      orderBy("createdAt", "desc"),
      limit(300)
    );
    return onSnapshot(q, (snap) =>
      setRecent(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, [role, listDate]);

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

  const todays = recent.filter((r) => matchShop(r.shopId, shopId, defaultShopId));
  const cashTotal = todays
    .filter((r) => (r.paymentMethod || "Cash") === "Cash")
    .reduce((s, r) => s + (r.total || 0), 0);
  const gpayTotal = todays
    .filter((r) => r.paymentMethod === "GPay")
    .reduce((s, r) => s + (r.total || 0), 0);

  const saleTerm = saleSearch.trim().toLowerCase();
  const shownSales = todays.filter((s) => {
    if (payFilter !== "all" && (s.paymentMethod || "Cash") !== payFilter) return false;
    if (saleTerm) {
      const text = (s.items || [])
        .map((it) => it.name + " " + (it.variant || "") + " " + (it.category || ""))
        .join(" ")
        .toLowerCase();
      if (!text.includes(saleTerm)) return false;
    }
    return true;
  });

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
    setPayment(sale.paymentMethod || "Cash");
    setEditId(sale.id);
    setSaved(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null);
    setCart({});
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

  async function removeSale(sale) {
    if (confirm(`Delete this sale of ${inr(sale.total)}?`)) {
      await deleteDoc(doc(db, "sales", sale.id));
    }
  }

  return (
    <div>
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
              <p className="label" style={{ fontSize: 14 }}>{cat}</p>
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
            <button type="button" className={"pay-btn" + (payment === "GPay" ? " active-gpay" : "")} onClick={() => setPayment("GPay")}>
              📱 GPay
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

      <div className="card day-summary">
        <div className="day-title">
          {(role === "owner" ? listDate : todayStr()) === todayStr()
            ? "Today"
            : new Date(listDate + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}
          <span className="muted"> · {todays.length} orders</span>
        </div>
        {canSeeTotals && (
          <div className="day-chips">
            <span className="chip cash">💵 Cash {inr(cashTotal)}</span>
            <span className="chip gpay">📱 GPay {inr(gpayTotal)}</span>
            <span className="chip total">Total {inr(cashTotal + gpayTotal)}</span>
          </div>
        )}
        {role === "owner" && (
          <input
            className="input"
            type="date"
            style={{ maxWidth: 170 }}
            value={listDate}
            max={todayStr()}
            onChange={(e) => setListDate(e.target.value)}
          />
        )}
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <div className="row" style={{ marginBottom: 10 }}>
          <select className="input" style={{ maxWidth: 160 }} value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
            <option value="all">All payments</option>
            <option value="Cash">💵 Cash only</option>
            <option value="GPay">📱 GPay only</option>
          </select>
          <input
            className="input"
            style={{ maxWidth: 260 }}
            placeholder="🔍 Filter by item / category…"
            value={saleSearch}
            onChange={(e) => setSaleSearch(e.target.value)}
          />
          {(payFilter !== "all" || saleSearch) && (
            <span className="muted">
              {shownSales.length} of {todays.length} orders
              {canSeeTotals && <> · {inr(shownSales.reduce((s, r) => s + (r.total || 0), 0))}</>}
            </span>
          )}
        </div>
        <table className="table">
          <thead>
            <tr><th>Time</th><th>Items</th><th>Payment</th><th>Total</th><th></th></tr>
          </thead>
          <tbody>
            {shownSales.map((s) => {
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
                  <td><span className={"pay-badge " + (pm === "GPay" ? "gpay" : "cash")}>{pm}</span></td>
                  <td style={{ fontWeight: 700 }}>{inr(s.total)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn-small" onClick={() => startEdit(s)}>Edit</button>{" "}
                    <button className="btn-ghost" onClick={() => removeSale(s)}>Delete</button>
                  </td>
                </tr>
              );
            })}
            {shownSales.length === 0 && (
              <tr><td colSpan={5} className="muted">No sales match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
