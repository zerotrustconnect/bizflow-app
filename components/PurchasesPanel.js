"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, where, getDocs,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, Timestamp, increment,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate, rangeOf } from "@/lib/format";
import { matchShop, PURCHASE_CATEGORIES, PURCHASE_UNITS, effectiveCategories } from "@/lib/constants";
import { downloadCsv } from "@/lib/csv";
import { buildReportPdf } from "@/lib/pdf";
import { confirmDialog } from "@/lib/confirmDialog";
import { numberGuards } from "@/lib/validation";
import { logStockHistory } from "@/lib/inventoryHistory";
import SearchableSelect from "@/components/SearchableSelect";
import PurchaseItemManager from "@/components/PurchaseItemManager";

const CATEGORIES = PURCHASE_CATEGORIES; // base list; custom ones merged in-component
const UNITS = PURCHASE_UNITS;
const MANAGE_OPTION = "➕ Manage Categories & Items";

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
  ["custom", "Custom range"],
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
  const [inventory, setInventory] = useState([]);
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [expiry, setExpiry] = useState("");
  const [date, setDate] = useState(todayStr());
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState(null);
  const [editOld, setEditOld] = useState(null);
  const [showManage, setShowManage] = useState(false);

  // Report filters
  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");

  // If the selected category gets renamed or deleted via Manage, keep the
  // form's selection valid (never leave a stale/gone category selected).
  useEffect(() => {
    if (category && allCats.length && !allCats.includes(category)) setCategory("");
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

  useEffect(() => {
    return onSnapshot(
      collection(db, "inventory"),
      (snap) => setInventory(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setInventory([])
    );
  }, []);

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

  // Item catalog for the currently selected category — this is what the
  // Item dropdown is built from, so nobody has to type a name (and risk
  // "Bread" / "bread" / "Bread Bun" duplicates) during a normal purchase.
  const catalogItems = useMemo(
    () =>
      inventory
        .filter((i) => matchShop(i.shopId, shopId, defaultShopId) && (i.category || "Other") === category)
        .sort((a, b) => (a.name || "").localeCompare(b.name || "")),
    [inventory, shopId, defaultShopId, category]
  );
  const itemOptions = catalogItems.map((i) => ({ value: i.name, label: i.name }));

  // Recently purchased items in this category — one tap to reuse instead
  // of hunting through the full dropdown.
  const recentItems = useMemo(() => {
    if (!category) return [];
    const seen = new Set();
    const out = [];
    for (const x of all) {
      if (!x.qty || (x.category || "Other") !== category) continue;
      if (!matchShop(x.shopId, shopId, defaultShopId)) continue;
      const name = x.description;
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ name, unit: x.unit || "" });
      if (out.length >= 6) break;
    }
    return out;
  }, [all, category, shopId, defaultShopId]);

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

  function onCategoryPick(v) {
    if (v === MANAGE_OPTION) { setShowManage(true); return; }
    setCategory(v);
    setItem("");
    setUnit("");
  }

  function onItemPick(name) {
    setItem(name);
    const entry = catalogItems.find((i) => i.name === name);
    if (entry) setUnit(entry.unit || "");
  }

  function pickRecent(r) {
    setItem(r.name);
    if (r.unit) setUnit(r.unit);
  }

  function onCategorySync(oldName, newName) {
    if (category !== oldName) return;
    setCategory(newName || "");
    if (!newName) setItem("");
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
      const oldValue = Number(match.data().stock) || 0;
      await updateDoc(doc(db, "inventory", match.id), {
        stock: increment(q),
        unit: unitV,
        category: cat,
        updatedAt: serverTimestamp(),
        ...expiryPatch,
      });
      logStockHistory({
        itemId: match.id,
        itemName: match.data().name || name,
        shopId: match.data().shopId ?? null,
        action: q >= 0 ? "purchased" : "adjusted",
        quantityChange: q,
        oldValue,
        newValue: oldValue + q,
        reason: q >= 0 ? "Purchase logged" : "Purchase edited — previous quantity reversed",
        notes: "",
      });
    } else {
      const ref = await addDoc(collection(db, "inventory"), {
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
      logStockHistory({
        itemId: ref.id,
        itemName: name.trim(),
        shopId: shopId || null,
        action: "purchased",
        quantityChange: q,
        oldValue: 0,
        newValue: q,
        reason: "Purchase logged (new item)",
        notes: "",
      });
    }
  }

  function startEdit(x) {
    setEditId(x.id);
    setEditOld(x);
    setItem(x.description || "");
    setQty(String(x.qty || ""));
    setUnit(x.unit || "");
    setCategory(x.category || "");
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
    if (!category || !item.trim() || !qty || !amount) return;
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

  const categoryOptions = allCats.map((c) => ({ value: c, label: c }));

  return (
    <div>
      <div className="card pim-purchase-card">
        <p className="section-title" style={{ marginTop: 0 }}>{editId ? "Edit purchase" : "Record a purchase"}</p>
        {editId && (
          <div className="edit-banner">
            <span>✏️ Editing purchase — inventory adjusts automatically</span>
            <button type="button" className="btn-small" onClick={cancelEdit}>Cancel</button>
          </div>
        )}
        <form onSubmit={addPurchase}>
          <div className="pim-flow-grid">
            <div className="pim-field">
              <label className="label">Category</label>
              <SearchableSelect
                value={category}
                options={categoryOptions}
                onChange={onCategoryPick}
                extraOption={MANAGE_OPTION}
                onExtra={() => setShowManage(true)}
                placeholder="Select category…"
              />
            </div>

            <div className="pim-field">
              <label className="label">Item</label>
              <SearchableSelect
                value={item}
                options={itemOptions}
                onChange={onItemPick}
                disabled={!category}
                placeholder={category ? "Select item…" : "Pick a category first"}
              />
              {category && recentItems.length > 0 && (
                <div className="pim-recent">
                  <span className="pim-recent-label">Recently purchased</span>
                  <div className="pim-recent-chips">
                    {recentItems.map((r) => (
                      <button
                        type="button"
                        key={r.name}
                        className={"pim-chip" + (item === r.name ? " active" : "")}
                        onClick={() => pickRecent(r)}
                      >
                        {r.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="pim-field pim-field-sm">
              <label className="label">Quantity</label>
              <input className="input" type="number" min="0" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="5" required {...numberGuards()} />
            </div>

            <div className="pim-field pim-field-sm">
              <label className="label">Unit</label>
              <input
                className="input"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="kg"
                list="purchase-units"
                required
              />
              <datalist id="purchase-units">
                {UNITS.map((u) => <option key={u} value={u} />)}
              </datalist>
            </div>

            <div className="pim-field pim-field-sm">
              <label className="label">Amount (₹)</label>
              <input className="input" type="number" min="0" step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="500" required {...numberGuards()} />
              {rate != null && <p className="muted" style={{ marginTop: 4 }}>{inr(rate)} / {unit || "unit"}</p>}
            </div>

            <div className="pim-field pim-field-sm">
              <label className="label">Expiry (optional)</label>
              <input className="input" type="date" value={expiry} min={todayStr()} onChange={(e) => setExpiry(e.target.value)} />
            </div>

            <div className="pim-field pim-field-sm">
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
          </div>

          <button className="btn pim-save-btn" disabled={busy || !category || !item || !qty || !amount}>
            {busy ? "Saving…" : editId ? "✓ Update purchase" : "Save Purchase"}
          </button>
        </form>
        <p className="muted" style={{ marginTop: 8 }}>
          Every purchase is added to 📦 Inventory automatically and counted in expenses for profit calculation.
        </p>
      </div>

      {showManage && (
        <PurchaseItemManager
          settings={settings}
          inventory={inventory}
          shopId={shopId}
          defaultShopId={defaultShopId}
          initialCategory={category}
          onClose={(cat) => {
            setShowManage(false);
            if (cat && cat !== category) { setCategory(cat); setItem(""); setUnit(""); }
          }}
          onCategorySync={onCategorySync}
        />
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Purchase report</p>
        <div className="filter-bar">
          <div className="f">
            <label className="label">Period</label>
            <SearchableSelect
              value={period}
              options={PERIODS.map(([id, label]) => ({ value: id, label }))}
              onChange={setPeriod}
            />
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
            <SearchableSelect
              value={catFilter}
              options={[{ value: "all", label: "All categories" }, ...allCats.map((c) => ({ value: c, label: c }))]}
              onChange={setCatFilter}
            />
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
        <div className="card pim-total-box" style={{ "--accent": "#dc2626", "--accent-bg": "#fef2f2", marginTop: 14 }}>
          <span className="pim-total-icon">🛒</span>
          <div>
            <div className="pim-total-label">Total Purchases</div>
            <div className="pim-total-row">
              <span className="pim-total-value">{inr(totalAmount)}</span>
              <span className="muted">{purchases.length} purchase{purchases.length === 1 ? "" : "s"} · {PERIODS.find(([id]) => id === period)?.[1]}</span>
            </div>
          </div>
        </div>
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
