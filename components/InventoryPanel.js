"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, query, orderBy, limit,
  updateDoc, deleteDoc, doc, serverTimestamp, increment,
} from "firebase/firestore";
import * as XLSX from "xlsx";
import { db } from "@/lib/firebase";
import { tsToDate } from "@/lib/format";
import { matchShop } from "@/lib/constants";
import { confirmDialog } from "@/lib/confirmDialog";
import { promptDialog } from "@/lib/promptDialog";
import { combinedStatus, STATUS_LABEL, STATUS_ORDER, STATUS_FILTER_OPTIONS } from "@/lib/inventoryStatus";
import { daysUntil, expiryUrgency, expiryLabel } from "@/lib/expiry";
import { logStockHistory } from "@/lib/inventoryHistory";
import { parseSearchQuery, matchesQuery } from "@/lib/inventorySearch";
import { bulkDelete } from "@/lib/inventoryBulk";
import { useInventoryStore } from "@/lib/inventoryStore";
import FixStockModal from "@/components/FixStockModal";
import ItemFormModal from "@/components/ItemFormModal";
import BulkActionModal from "@/components/BulkActionModal";
import ReconcileModal from "@/components/ReconcileModal";
import ImportInventoryModal from "@/components/ImportInventoryModal";
import ExportInventoryModal from "@/components/ExportInventoryModal";

const ACTION_LABEL = { used: "Used", purchased: "Purchased", set: "Set", adjusted: "Adjusted" };

const SORT_FNS = {
  name: (a, b) => a.name.localeCompare(b.name),
  stock: (a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0),
  reorderPoint: (a, b) => (Number(a.lowThreshold) || 0) - (Number(b.lowThreshold) || 0),
  status: (a, b) => STATUS_ORDER[a._status] - STATUS_ORDER[b._status],
  expires: (a, b) => {
    const ea = a._expiryDate ? a._expiryDate.getTime() : Infinity;
    const eb = b._expiryDate ? b._expiryDate.getTime() : Infinity;
    return ea - eb;
  },
};

function priorityOrder(arr) {
  return [...arr].sort((a, b) => STATUS_ORDER[a._status] - STATUS_ORDER[b._status] || a.name.localeCompare(b.name));
}

function SortHead({ column, label, sortBy, sortOrder, onSort, align }) {
  const active = sortBy === column;
  const arrow = active ? (sortOrder === "asc" ? "↑" : "↓") : "↕";
  return (
    <th
      onClick={() => onSort(column)}
      className={"inv-sort-th" + (active ? " active" : "")}
      style={align ? { textAlign: align } : undefined}
    >
      {label} <span className="inv-sort-arrow">{arrow}</span>
    </th>
  );
}

export default function InventoryPanel({ shopId, defaultShopId, shops = [] }) {
  const shopName = shops.find((s) => s.id === shopId)?.name;
  const [tab, setTab] = useState("current"); // "current" | "log" — Current Stock / Transaction Log
  const [items, setItems] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [history, setHistory] = useState([]);
  const [historySearch, setHistorySearch] = useState("");
  const [fixItem, setFixItem] = useState(null);
  const [formModal, setFormModal] = useState(null); // { mode: "add"|"edit", item? }
  const [bulkModal, setBulkModal] = useState(null); // { kind: "usage"|"adjust" }
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [moreMenuFor, setMoreMenuFor] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const {
    view, setView,
    sortBy, sortOrder, setSort,
    search, setSearch,
    statusFilter, setStatusFilter,
    categoryFilter, setCategoryFilter,
    selectedIds, toggleSelect, selectAll, clearSelection, isSelected,
  } = useInventoryStore();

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

  // Reset selection whenever the active shop changes so a bulk action can
  // never accidentally target another shop's items.
  useEffect(() => { clearSelection(); }, [shopId]); // eslint-disable-line react-hooks/exhaustive-deps

  const stockAll = items.filter((i) => matchShop(i.shopId, shopId, defaultShopId));
  const stock = stockAll.filter((i) => !!i.archived === showArchived);
  const archivedCount = stockAll.filter((i) => i.archived).length;

  const withStatus = useMemo(
    () =>
      stock.map((i) => {
        const expiryDate = tsToDate(i.nextExpiry);
        return {
          ...i,
          _expiryDate: expiryDate,
          _daysLeft: expiryDate ? daysUntil(expiryDate) : null,
          _status: combinedStatus(i.stock, i.lowThreshold, expiryDate),
        };
      }),
    [stock]
  );

  const categories = useMemo(
    () => [...new Set(stockAll.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [stockAll]
  );

  const parsedQuery = useMemo(() => parseSearchQuery(search), [search]);

  const filtered = useMemo(() => {
    return withStatus
      .filter((i) => matchesQuery(i, parsedQuery, i._status, i._expiryDate))
      .filter((i) => {
        if (statusFilter === "all") return true;
        if (statusFilter === "starred") return !!i.favorite;
        return i._status === statusFilter;
      })
      .filter((i) => categoryFilter === "all" || i.category === categoryFilter);
  }, [withStatus, parsedQuery, statusFilter, categoryFilter]);

  const gridShown = useMemo(() => priorityOrder(filtered), [filtered]);
  const listShown = useMemo(() => {
    if (!sortBy) return priorityOrder(filtered);
    const sorted = [...filtered].sort(SORT_FNS[sortBy]);
    return sortOrder === "desc" ? sorted.reverse() : sorted;
  }, [filtered, sortBy, sortOrder]);
  const shown = view === "grid" ? gridShown : listShown;

  const stats = useMemo(() => {
    const s = { total: withStatus.length, critical: 0, warning: 0, expiring: 0, healthy: 0 };
    for (const i of withStatus) s[i._status]++;
    return s;
  }, [withStatus]);

  const { lowItems, expiringSoon, expired } = useMemo(() => {
    const lowItems = withStatus.filter((i) => i._status === "critical" || i._status === "warning");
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

  // ---------- Single-item actions ----------
  async function useStock(i) {
    const n = await promptDialog(`How much ${i.name} was used?`, { title: "Log usage", placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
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

  async function setLevel(i) {
    const n = await promptDialog(`Alert me when ${i.name} stock is at or below:`, { title: "Set reorder point", defaultValue: i.lowThreshold ?? 2, placeholder: i.unit || "units", numeric: true, min: 0, step: "0.01" });
    if (n === null) return;
    const q = Number(n);
    if (isNaN(q) || q < 0) return alert("Enter a valid number.");
    await updateDoc(doc(db, "inventory", i.id), { lowThreshold: q });
  }

  async function toggleFavorite(i) {
    await updateDoc(doc(db, "inventory", i.id), { favorite: !i.favorite });
  }

  async function toggleArchive(i) {
    const archiving = !i.archived;
    if (archiving && !(await confirmDialog(`Archive "${i.name}"? It will be hidden from Current Stock until unarchived.`, { title: "Archive item?", confirmText: "Archive" }))) return;
    await updateDoc(doc(db, "inventory", i.id), { archived: archiving });
    setMoreMenuFor(null);
  }

  async function remove(i) {
    if (await confirmDialog(`Delete "${i.name}" from inventory? This can't be undone.`, { title: "Delete item?", confirmText: "Delete", danger: true })) {
      const oldValue = Number(i.stock) || 0;
      logStockHistory({
        itemId: i.id, itemName: i.name, shopId: i.shopId,
        action: "adjusted", quantityChange: -oldValue, oldValue, newValue: 0,
        reason: "Item deleted", notes: "",
      });
      await deleteDoc(doc(db, "inventory", i.id));
    }
    setMoreMenuFor(null);
  }

  function viewHistory(i) {
    setHistorySearch(i.name);
    setTab("log");
  }

  // ---------- Bulk selection helpers ----------
  const selectedItems = stock.filter((i) => selectedIds.includes(i.id));
  const allVisibleSelected = shown.length > 0 && shown.every((i) => selectedIds.includes(i.id));

  function toggleSelectAllVisible() {
    if (allVisibleSelected) clearSelection();
    else selectAll(shown.map((i) => i.id));
  }

  const ItemCheckbox = ({ i }) => (
    <input
      type="checkbox"
      className="inv-checkbox"
      checked={isSelected(i.id)}
      onChange={() => toggleSelect(i.id)}
      onClick={(e) => e.stopPropagation()}
      aria-label={"Select " + i.name}
    />
  );

  const FavoriteStar = ({ i }) => (
    <button
      type="button"
      className={"inv-star" + (i.favorite ? " active" : "")}
      onClick={(e) => { e.stopPropagation(); toggleFavorite(i); }}
      aria-label={i.favorite ? "Remove from favorites" : "Add to favorites"}
      title={i.favorite ? "Remove from favorites" : "Add to favorites"}
    >
      {i.favorite ? "★" : "☆"}
    </button>
  );

  const MoreMenu = ({ i }) => (
    <div className="inv-more-wrap">
      <button type="button" className="more-menu-btn" onClick={(e) => { e.stopPropagation(); setMoreMenuFor(moreMenuFor === i.id ? null : i.id); }}>⋮</button>
      {moreMenuFor === i.id && (
        <div className="more-menu" onClick={(e) => e.stopPropagation()}>
          <div className="more-menu-item" onClick={() => { setFormModal({ mode: "edit", item: i }); setMoreMenuFor(null); }}>Edit Item Details</div>
          <div className="more-menu-item" onClick={() => { setLevel(i); setMoreMenuFor(null); }}>Set Reorder Point</div>
          <div className="more-menu-item" onClick={() => { viewHistory(i); setMoreMenuFor(null); }}>View Full History</div>
          <div className="more-menu-item" onClick={() => toggleArchive(i)}>{i.archived ? "Unarchive Item" : "Archive Item"}</div>
          <div className="more-menu-item danger" onClick={() => remove(i)}>Delete Item</div>
        </div>
      )}
    </div>
  );

  function ItemActions({ i }) {
    return (
      <div className="row-actions">
        <button className="primary-btn" onClick={() => useStock(i)}>Log Usage</button>
        <button className="secondary-btn" onClick={() => setFixItem(i)}>Adjust Stock</button>
        <button className="link-btn" onClick={() => viewHistory(i)}>View History</button>
        <MoreMenu i={i} />
      </div>
    );
  }

  const criticalAndExpiring = withStatus.filter((i) => i._status === "critical" || i._status === "expiring");

  return (
    <div onClick={() => moreMenuFor && setMoreMenuFor(null)}>
      <div className="inv-subtabs-row">
        <div className="subtabs">
          <button className={"subtab" + (tab === "current" ? " active" : "")} onClick={() => setTab("current")}>📦 Current Stock</button>
          <button className={"subtab" + (tab === "log" ? " active" : "")} onClick={() => setTab("log")}>🕒 Transaction Log</button>
        </div>
        <div className="inv-bell-wrap" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="inv-bell-btn" onClick={() => setNotifOpen((v) => !v)} title="Alerts">
            🔔{criticalAndExpiring.length > 0 && <span className="inv-bell-badge">{criticalAndExpiring.length}</span>}
          </button>
          {notifOpen && (
            <div className="more-menu inv-bell-menu">
              {criticalAndExpiring.length === 0 && <div className="more-menu-item">No alerts right now.</div>}
              {criticalAndExpiring.map((i) => (
                <div key={i.id} className="more-menu-item" onClick={() => { setTab("current"); setStatusFilter(i._status); setNotifOpen(false); }}>
                  {STATUS_LABEL[i._status]} — {i.name}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {tab === "current" ? (
        <>
          {expired.length > 0 && (
            <div className="alert-banner alert-red">
              ❌ Expired: {expired.map((x) => `${x.description} (${fmtD(x.e)})`).join(", ")} — check and discard.
            </div>
          )}
          {expiringSoon.length > 0 && (
            <div className="alert-banner alert-amber">
              ⏰ Expiring Soon — {expiringSoon.length} item{expiringSoon.length === 1 ? "" : "s"} expire within 7 days: {expiringSoon.map((x) => `${x.description} (${fmtD(x.e)})`).join(", ")}
            </div>
          )}
          {lowItems.length > 0 && (
            <div className="alert-banner alert-red">
              🔴 Action Required — {lowItems.length} item{lowItems.length === 1 ? "" : "s"} need attention: {lowItems.map((i) => `${i.name} (${i.stock} ${i.unit || ""})`).join(", ")}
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
            <div className="inv-stat inv-stat-warning"><span className="inv-stat-label">Below Reorder Point</span><span className="inv-stat-value">{stats.warning}</span></div>
            <div className="inv-stat inv-stat-expiring"><span className="inv-stat-label">Expiring Soon</span><span className="inv-stat-value">{stats.expiring}</span></div>
            <div className="inv-stat inv-stat-healthy"><span className="inv-stat-label">Healthy</span><span className="inv-stat-value">{stats.healthy}</span></div>
          </div>

          <div className="row inv-toolbar" style={{ margin: "16px 0" }}>
            <input
              className="input"
              style={{ maxWidth: 260 }}
              placeholder="🔍 Search items, or status:critical, expires:<7…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select className="input" style={{ maxWidth: 200 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              {STATUS_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              <option value="starred">⭐ Starred</option>
            </select>
            {categories.length > 0 && (
              <select className="input" style={{ maxWidth: 180 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">All categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <div className="inv-view-toggle" role="tablist" aria-label="Current stock view">
              <button type="button" className={"inv-view-btn" + (view === "grid" ? " active" : "")} onClick={() => setView("grid")} title="Grid view">▦ Grid</button>
              <button type="button" className={"inv-view-btn" + (view === "list" ? " active" : "")} onClick={() => setView("list")} title="List view">☰ List</button>
            </div>
            <button className="btn-small" onClick={() => setFormModal({ mode: "add" })}>+ Add item</button>
            <button className="btn-small" onClick={() => setExportOpen(true)}>⬇ Export</button>
            <button className="btn-small" onClick={() => setImportOpen(true)}>⬆ Import</button>
            <button className="btn-small" onClick={() => setReconcileOpen(true)}>🧮 Stock count</button>
            {archivedCount > 0 && (
              <button className="link-btn" onClick={() => setShowArchived((v) => !v)}>
                {showArchived ? "← Back to active items" : `Show archived (${archivedCount})`}
              </button>
            )}
          </div>
          <p className="muted" style={{ marginTop: -8, marginBottom: 12 }}>
            {shown.length} of {stock.length} items · stock increases automatically when you log purchases with quantity in Expenses
          </p>

          {selectedIds.length > 0 && (
            <div className="inv-bulk-bar">
              <span>
                {allVisibleSelected ? `All ${shown.length} selected` : `${selectedIds.length} item${selectedIds.length === 1 ? "" : "s"} selected`}
              </span>
              <button className="btn-small" onClick={() => setBulkModal({ kind: "usage" })}>Log Usage</button>
              <button className="btn-small" onClick={() => setBulkModal({ kind: "adjust" })}>Adjust Stock</button>
              <button
                className="btn-ghost"
                onClick={async () => {
                  if (await confirmDialog(`Delete ${selectedItems.length} selected item(s)? This can't be undone.`, { title: "Delete items?", confirmText: "Delete", danger: true })) {
                    await bulkDelete(selectedItems);
                    clearSelection();
                  }
                }}
              >
                Delete
              </button>
              <button className="link-btn" onClick={toggleSelectAllVisible}>{allVisibleSelected ? "Unselect all" : "Select all"}</button>
              <button className="link-btn" onClick={clearSelection}>Clear selection</button>
            </div>
          )}

          {view === "grid" ? (
            <div className="inv-card-grid">
              {shown.map((i) => {
                const isNegative = Number(i.stock) < 0;
                return (
                  <div key={i.id} className={"inv-card inv-card-" + i._status + (isSelected(i.id) ? " inv-card-selected" : "")}>
                    <div className="inv-card-bar" />
                    <ItemCheckbox i={i} />
                    <FavoriteStar i={i} />
                    <div className="inv-card-body">
                      <div className="inv-card-head">
                        <h3 className="inv-card-name">{i.name}</h3>
                        <span className="inv-card-badge">{STATUS_LABEL[i._status]}</span>
                      </div>
                      {i.category && <p className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>{i.category}</p>}

                      <div className="inv-card-stock">
                        <div>
                          <span className="inv-card-stock-label">Current Stock</span>
                          <span className={"inv-card-stock-value" + (isNegative ? " inv-card-stock-negative" : "")}>
                            {Math.round(Number(i.stock) * 100) / 100} {i.unit || ""}{isNegative ? " (negative)" : ""}
                          </span>
                        </div>
                        <div className="inv-card-meta">
                          <div>
                            <span className="inv-card-meta-label">Reorder Point</span>
                            <button className="link-btn" onClick={() => setLevel(i)}>{i.lowThreshold ?? "—"} {i.unit || ""} · Edit</button>
                          </div>
                          <div>
                            <span className="inv-card-meta-label">Expires</span>
                            <span className={"inv-expiry-badge inv-expiry-" + (expiryUrgency(i._daysLeft) || "none")}>
                              {i._expiryDate ? expiryLabel(i._expiryDate, i._daysLeft) : "—"}
                            </span>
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
                    ? "No inventory yet — log a purchase with quantity & unit in the Expenses tab, or add one with \"+ Add item\" above."
                    : "No items match your search/filter."}
                </div>
              )}
            </div>
          ) : (
            <div className="card" style={{ overflowX: "auto" }}>
              <table className="table table-cards inv-list-table">
                <thead>
                  <tr>
                    <th><input type="checkbox" className="inv-checkbox" checked={allVisibleSelected} onChange={toggleSelectAllVisible} aria-label="Select all" /></th>
                    <th>★</th>
                    <SortHead column="name" label="Item Name" sortBy={sortBy} sortOrder={sortOrder} onSort={setSort} />
                    <SortHead column="stock" label="Current Stock" sortBy={sortBy} sortOrder={sortOrder} onSort={setSort} align="right" />
                    <SortHead column="reorderPoint" label="Reorder Point" sortBy={sortBy} sortOrder={sortOrder} onSort={setSort} align="right" />
                    <SortHead column="status" label="Status" sortBy={sortBy} sortOrder={sortOrder} onSort={setSort} align="center" />
                    <SortHead column="expires" label="Expires" sortBy={sortBy} sortOrder={sortOrder} onSort={setSort} align="right" />
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((i) => {
                    const isNegative = Number(i.stock) < 0;
                    return (
                      <tr key={i.id} className={isSelected(i.id) ? "inv-row-selected" : ""}>
                        <td><ItemCheckbox i={i} /></td>
                        <td><FavoriteStar i={i} /></td>
                        <td style={{ fontWeight: 600 }} data-label="" className="tc-title">
                          {i.name}
                          {i.category && <span className="muted" style={{ fontWeight: 500 }}> · {i.category}</span>}
                        </td>
                        <td data-label="Current Stock" style={{ textAlign: "right" }}>
                          <span className={"stock-badge " + (i._status === "healthy" ? "stock-ok" : "stock-low")}>
                            {Math.round(Number(i.stock) * 100) / 100} {i.unit || ""}{isNegative ? " (neg)" : ""}
                          </span>
                        </td>
                        <td className="muted" data-label="Reorder Point" style={{ textAlign: "right" }}>
                          <div className="row-actions" style={{ justifyContent: "flex-end" }}>
                            <span>{i.lowThreshold ?? "—"} {i.unit || ""}</span>
                            <button className="link-btn" onClick={() => setLevel(i)}>Edit</button>
                          </div>
                        </td>
                        <td data-label="Status" style={{ textAlign: "center" }}>
                          <span className={"inv-status-chip inv-status-" + i._status}>{STATUS_LABEL[i._status]}</span>
                        </td>
                        <td className="muted" data-label="Expires" style={{ textAlign: "right" }}>
                          <span className={"inv-expiry-badge inv-expiry-" + (expiryUrgency(i._daysLeft) || "none")}>
                            {i._expiryDate ? expiryLabel(i._expiryDate, i._daysLeft) : "—"}
                          </span>
                        </td>
                        <td style={{ whiteSpace: "nowrap", textAlign: "right" }} className="tc-actions" data-label="">
                          <ItemActions i={i} />
                        </td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && (
                    <tr><td colSpan={8} className="muted">
                      {stock.length === 0
                        ? "No inventory yet — log a purchase with quantity & unit in the Expenses tab, or add one with \"+ Add item\" above."
                        : "No items match your search/filter."}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          <button type="button" className="inv-fab" onClick={() => setFormModal({ mode: "add" })} title="Add item" aria-label="Add item">+</button>
        </>
      ) : (
        <>
          <div className="row" style={{ margin: "16px 0" }}>
            <input className="input" style={{ maxWidth: 260 }} placeholder="🔍 Filter by item name…" value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} />
            <span className="muted">{shownHistory.length} change{shownHistory.length === 1 ? "" : "s"}</span>
            <button
              className="btn-small"
              onClick={() => {
                const rows = shownHistory.map((h) => ({
                  Item: h.itemName || "", Action: ACTION_LABEL[h.action] || h.action,
                  Change: h.quantityChange, "Old → New": `${h.oldValue} → ${h.newValue}`,
                  Reason: h.reason || "", By: h.by || "", When: fmtDT(h.createdAt),
                }));
                const ws = XLSX.utils.json_to_sheet(rows);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Transaction Log");
                XLSX.writeFile(wb, "transaction-log.csv", { bookType: "csv" });
              }}
            >
              ⬇ Export CSV
            </button>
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
      {formModal && (
        <ItemFormModal
          mode={formModal.mode}
          item={formModal.item}
          shopId={shopId}
          categories={categories}
          onClose={() => setFormModal(null)}
        />
      )}
      {bulkModal && (
        <BulkActionModal
          kind={bulkModal.kind}
          items={selectedItems}
          onClose={() => setBulkModal(null)}
          onDone={clearSelection}
        />
      )}
      {reconcileOpen && (
        <ReconcileModal items={stock} onClose={() => setReconcileOpen(false)} />
      )}
      {importOpen && (
        <ImportInventoryModal items={stockAll} shopId={shopId} onClose={() => setImportOpen(false)} />
      )}
      {exportOpen && (
        <ExportInventoryModal items={withStatus} stats={stats} shopName={shopName} onClose={() => setExportOpen(false)} />
      )}
    </div>
  );
}
