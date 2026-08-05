"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, limit,
  updateDoc, deleteDoc, doc, serverTimestamp, increment,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop } from "@/lib/constants";
import { confirmDialog } from "@/lib/confirmDialog";
import { promptDialog } from "@/lib/promptDialog";
import { stockStatus, STATUS_LABEL, STATUS_ORDER } from "@/lib/inventoryStatus";
import { logStockHistory } from "@/lib/inventoryHistory";
import FixStockModal from "@/components/FixStockModal";

export default function InventoryPanel({ shopId, defaultShopId }) {
  const [tab, setTab] = useState("list"); // "list" | "history"
  const [view, setView] = useState("grid"); // "grid" | "table" — Stock List display
  const [items, setItems] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [history, setHistory] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [historySearch, setHistorySearch] = useState("");
  const [fixItem, setFixItem] = useState(null);

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, "inventory"), orderBy("name")), (snap) =>
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(collection(db, "expenses"), (snap) =>
      setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(
      query(collection(db, "stockHistory"), orderBy("createdAt", "desc"), limit(300)),
      (snap) => setHistory(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setHistory([])
    );
    return () => { u1(); u2(); u3(); };
  }, []);

  const stock = items.filter((i) => matchShop(i.shopId, shopId, defaultShopId));
  const term = search.trim().toLowerCase();
  const withStatus = stock.map((i) => ({ ...i, _status: stockStatus(i.stock, i.lowThreshold) }));
  const shown = withStatus
    .filter((i) => !term || i.name.toLowerCase().includes(term))
    .filter((i) => statusFilter === "all" || i._status === statusFilter)
    .sort((a, b) => STATUS_ORDER[a._status] - STATUS_ORDER[b._status] || a.name.localeCompare(b.name));

  const stats = useMemo(() => {
    const s = { total: withStatus.length, critical: 0, warning: 0, healthy: 0 };
    for (const i of withStatus) s[i._status]++;
    return s;
  }, [withStatus]);

  const { lowItems, expiringSoon, expired } = useMemo(() => {
    const lowItems = withStatus.filter((i) => i._status !== "healthy");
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
  }, [withStatus, expenses, shopId, defaultShopId]);

  const shownHistory = useMemo(() => {
    const t = historySearch.trim().toLowerCase();
    return history
      .filter((h) => matchShop(h.shopId, shopId, defaultShopId))
      .filter((h) => !t || (h.itemName || "").toLowerCase().includes(t));
  }, [history, historySearch, shopId, defaultShopId]);

  const fmtD = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const fmtDT = (ts) => {
    const d = tsToDate(ts);
    return d ? d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  };

  const ACTION_LABEL = { used: "− Used", purchased: "+ Purchased", set: "Set to", adjusted: "Adjusted" };

  async function useStock(i) {
    const n = await promptDialog(`How much ${i.name} was used?`, { title: "Use stock", placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
    if (n === null) return;
    const q = Number(n);
    if (isNaN(q) || q <= 0) return alert("Enter a valid quantity.");
    const oldValue = Number(i.stock) || 0;
    await updateDoc(doc(db, "inventory", i.id), { stock: increment(-q), updatedAt: serverTimestamp() });
    logStockHistory({
      itemId: i.id, itemName: i.name, shopId: i.shopId,
      action: "used", quantityChange: -q, oldValue, newValue: oldValue - q,
      reason: "Stock used", notes: "",
    });
  }

  async function setStock(i) {
    const n = await promptDialog(`Set current stock of ${i.name}:`, { title: "Set stock", defaultValue: i.stock, placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
    if (n === null) return;
    const q = Number(n);
    if (isNaN(q) || q < 0) return alert("Enter a valid quantity.");
    const oldValue = Number(i.stock) || 0;
    await updateDoc(doc(db, "inventory", i.id), { stock: q, updatedAt: serverTimestamp() });
    logStockHistory({
      itemId: i.id, itemName: i.name, shopId: i.shopId,
      action: "set", quantityChange: q - oldValue, oldValue, newValue: q,
      reason: "Manually set stock", notes: "",
    });
  }

  async function setLevel(i) {
    const n = await promptDialog(`Alert me when ${i.name} stock is at or below:`, { title: "Set reorder point", defaultValue: i.lowThreshold ?? 2, placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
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

  // Shared action buttons — used by both the card grid and the table list
  // view so the two stay in sync as behaviour changes.
  function ItemActions({ i }) {
    const isNegative = Number(i.stock) < 0;
    return (
      <div className="row-actions">
        {isNegative ? (
          <button className="btn-small" style={{ background: "#fef2f2", color: "var(--red)", borderColor: "#fecaca" }} onClick={() => setFixItem(i)}>Fix stock →</button>
        ) : (
          <button className="btn-small" onClick={() => useStock(i)}>− Use</button>
        )}
        <button className="btn-small" onClick={() => setStock(i)}>Set stock</button>
        <button className="link-btn" onClick={() => { setHistorySearch(i.name); setTab("history"); }}>History</button>
        <button className="btn-ghost" onClick={() => remove(i)}>Delete</button>
      </div>
    );
  }

  return (
    <div>
      <div className="subtabs" style={{ marginBottom: 16 }}>
        <button className={"subtab" + (tab === "list" ? " active" : "")} onClick={() => setTab("list")}>📦 Stock List</button>
        <button className={"subtab" + (tab === "history" ? " active" : "")} onClick={() => setTab("history")}>🕒 Stock History</button>
      </div>

      {tab === "list" ? (
        <>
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
          {lowItems.length > 0 && (
            <div className="alert-banner alert-red">
              ⚠️ Needs attention: {lowItems.map((i) => `${i.name} (${i.stock} ${i.unit || ""})`).join(", ")} — restock soon.
            </div>
          )}
          {lowItems.length === 0 && expired.length === 0 && expiringSoon.length === 0 && (
            <div className="alert-banner" style={{ background: "#ecfdf5", border: "1px solid #86efac", color: "#15803d" }}>
              ✅ All good — no low stock or expiry alerts.
            </div>
          )}

          <div className="inv-stats">
            <div className="inv-stat"><span className="inv-stat-label">Total items</span><span className="inv-stat-value">{stats.total}</span></div>
            <div className="inv-stat inv-stat-critical"><span className="inv-stat-label">Critical</span><span className="inv-stat-value">{stats.critical}</span></div>
            <div className="inv-stat inv-stat-warning"><span className="inv-stat-label">Low stock</span><span className="inv-stat-value">{stats.warning}</span></div>
            <div className="inv-stat inv-stat-healthy"><span className="inv-stat-label">Healthy</span><span className="inv-stat-value">{stats.healthy}</span></div>
          </div>

          <div className="row" style={{ margin: "16px 0" }}>
            <input className="input" style={{ maxWidth: 260 }} placeholder="🔍 Search inventory…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="input" style={{ maxWidth: 180 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="critical">🔴 Critical</option>
              <option value="warning">⚠️ Low stock</option>
              <option value="healthy">✅ Healthy</option>
            </select>
            <div className="inv-view-toggle" role="tablist" aria-label="Stock list view">
              <button type="button" className={"inv-view-btn" + (view === "grid" ? " active" : "")} onClick={() => setView("grid")} title="Grid view">▦ Grid</button>
              <button type="button" className={"inv-view-btn" + (view === "table" ? " active" : "")} onClick={() => setView("table")} title="List view">☰ List</button>
            </div>
            <span className="muted">{shown.length} of {stock.length} items · stock increases automatically when you log purchases with quantity in Expenses</span>
          </div>

          {view === "grid" ? (
            <div className="inv-card-grid">
              {shown.map((i) => {
                const isNegative = Number(i.stock) < 0;
                const exp = tsToDate(i.nextExpiry);
                return (
                  <div key={i.id} className={"inv-card inv-card-" + i._status}>
                    <div className="inv-card-bar" />
                    <div className="inv-card-body">
                      <div className="inv-card-head">
                        <h3 className="inv-card-name">{i.name}</h3>
                        <span className="inv-card-badge">{STATUS_LABEL[i._status]}</span>
                      </div>
                      {i.category && <p className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>{i.category}</p>}

                      <div className="inv-card-stock">
                        <div>
                          <span className="inv-card-stock-label">Stock level</span>
                          <span className={"inv-card-stock-value" + (isNegative ? " inv-card-stock-negative" : "")}>
                            {Math.round(Number(i.stock) * 100) / 100} {i.unit || ""}{isNegative ? " (negative)" : ""}
                          </span>
                        </div>
                        <div className="inv-card-meta">
                          <div>
                            <span className="inv-card-meta-label">Reorder at</span>
                            <button className="link-btn" onClick={() => setLevel(i)}>{i.lowThreshold ?? "—"} {i.unit || ""} · Edit</button>
                          </div>
                          <div>
                            <span className="inv-card-meta-label">Next expiry</span>
                            <span>{exp ? fmtD(exp) : "—"}</span>
                          </div>
                        </div>
                      </div>

                      <div style={{ marginTop: 12 }}>
                        <ItemActions i={i} />
                      </div>
                    </div>
                  </div>
                );
              })}
              {shown.length === 0 && (
                <div className="muted" style={{ padding: "24px 4px" }}>
                  {stock.length === 0
                    ? "No inventory yet — log a purchase with quantity & unit in the Expenses tab and it will appear here."
                    : "No items match your search/filter."}
                </div>
              )}
            </div>
          ) : (
            <div className="card" style={{ overflowX: "auto" }}>
              <table className="table table-cards">
                <thead>
                  <tr><th>Item</th><th>Status</th><th>Stock</th><th>Reorder at</th><th>Next expiry</th><th></th></tr>
                </thead>
                <tbody>
                  {shown.map((i) => {
                    const isNegative = Number(i.stock) < 0;
                    const exp = tsToDate(i.nextExpiry);
                    return (
                      <tr key={i.id}>
                        <td style={{ fontWeight: 600 }} data-label="" className="tc-title">
                          {i.name}
                          {i.category && <span className="muted" style={{ fontWeight: 500 }}> · {i.category}</span>}
                        </td>
                        <td data-label="Status">
                          <span className={"inv-status-chip inv-status-" + i._status}>{STATUS_LABEL[i._status]}</span>
                        </td>
                        <td data-label="Stock">
                          <span className={"stock-badge " + (i._status === "healthy" ? "stock-ok" : "stock-low")}>
                            {Math.round(Number(i.stock) * 100) / 100} {i.unit || ""}{isNegative ? " (neg)" : ""}
                          </span>
                        </td>
                        <td className="muted" data-label="Reorder at">
                          <div className="row-actions">
                            <span>{i.lowThreshold ?? "—"} {i.unit || ""}</span>
                            <button className="link-btn" onClick={() => setLevel(i)}>Edit</button>
                          </div>
                        </td>
                        <td className="muted" data-label="Next expiry">{exp ? fmtD(exp) : "—"}</td>
                        <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                          <ItemActions i={i} />
                        </td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && (
                    <tr><td colSpan={6} className="muted">
                      {stock.length === 0
                        ? "No inventory yet — log a purchase with quantity & unit in the Expenses tab and it will appear here."
                        : "No items match your search/filter."}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="row" style={{ margin: "16px 0" }}>
            <input className="input" style={{ maxWidth: 260 }} placeholder="🔍 Filter by item name…" value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} />
            <span className="muted">{shownHistory.length} change{shownHistory.length === 1 ? "" : "s"}</span>
          </div>
          <div className="card" style={{ overflowX: "auto" }}>
            <table className="table table-cards">
              <thead>
                <tr><th>Item</th><th>Action</th><th>Change</th><th>Old → New</th><th>Reason</th><th>By</th><th>When</th></tr>
              </thead>
              <tbody>
                {shownHistory.map((h) => (
                  <tr key={h.id}>
                    <td style={{ fontWeight: 600 }} data-label="Item">{h.itemName || "—"}</td>
                    <td className="muted" data-label="Action">{ACTION_LABEL[h.action] || h.action}</td>
                    <td data-label="Change">
                      <span className={h.quantityChange < 0 ? "vendor-stat-value red" : "vendor-stat-value"}>
                        {h.quantityChange > 0 ? "+" : ""}{Math.round(Number(h.quantityChange) * 100) / 100}
                      </span>
                    </td>
                    <td className="muted" data-label="Old → New">{h.oldValue} → {h.newValue}</td>
                    <td className="muted" data-label="Reason">{h.reason || "—"}</td>
                    <td className="muted" data-label="By">{h.by || "—"}</td>
                    <td className="muted" data-label="When">{fmtDT(h.createdAt)}</td>
                  </tr>
                ))}
                {shownHistory.length === 0 && (
                  <tr><td colSpan={7} className="muted">No stock changes logged yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {fixItem && <FixStockModal item={fixItem} onClose={() => setFixItem(null)} />}
    </div>
  );
}
