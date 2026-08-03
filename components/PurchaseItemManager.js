"use client";

import { useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import {
  doc, setDoc, arrayUnion, arrayRemove,
  collection, addDoc, updateDoc, deleteDoc,
  query, where, getDocs, writeBatch, serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { confirmDialog } from "@/lib/confirmDialog";
import {
  PURCHASE_CATEGORIES, PURCHASE_UNITS,
  effectiveCategories, categoriesFullFlag, matchShop,
} from "@/lib/constants";

// One modal for everything to do with the purchase item catalog: add,
// rename, and delete categories, plus manage the items that live under
// each one (the list the Purchases form's Item dropdown is built from).
// Items are stored as ordinary "inventory" docs (name/category/unit/stock)
// — adding one here just creates it with 0 stock so it's pickable before
// it's ever actually been bought.
export default function PurchaseItemManager({
  settings = {},
  inventory = [],
  shopId,
  defaultShopId,
  initialCategory,
  onClose,
  onCategorySync, // called when the category the parent form had selected got renamed/removed
}) {
  const settingsField = "purchaseCategories";
  const flagField = categoriesFullFlag(settingsField);
  const settingsRef = doc(db, "settings", "app");
  const cats = effectiveCategories(PURCHASE_CATEGORIES, settings, settingsField);

  const [selectedCat, setSelectedCat] = useState(
    initialCategory && cats.includes(initialCategory) ? initialCategory : cats[0] || ""
  );

  const [newCatName, setNewCatName] = useState("");
  const [editingCat, setEditingCat] = useState(null);
  const [editCatValue, setEditCatValue] = useState("");

  const [showAddItem, setShowAddItem] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemUnit, setNewItemUnit] = useState(PURCHASE_UNITS[0]);

  const [editingItem, setEditingItem] = useState(null);
  const [editItemName, setEditItemName] = useState("");
  const [editItemUnit, setEditItemUnit] = useState("");

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const items = inventory
    .filter((i) => matchShop(i.shopId, shopId, defaultShopId) && (i.category || "Other") === selectedCat)
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));

  function existsCat(name, ignoring) {
    return cats.some((c) => c !== ignoring && c.toLowerCase() === name.toLowerCase());
  }
  function existsItem(name, ignoring) {
    return items.some((i) => i.id !== ignoring && (i.name || "").toLowerCase() === name.toLowerCase());
  }

  async function ensureMaterialized() {
    if (settings[flagField]) return;
    await setDoc(settingsRef, { [settingsField]: cats, [flagField]: true }, { merge: true });
  }

  // ---- Category CRUD ----
  async function addCategory() {
    const name = newCatName.trim();
    if (!name) return;
    if (existsCat(name)) { setError(`"${name}" already exists.`); return; }
    setBusy("__addcat__"); setError("");
    try {
      await ensureMaterialized();
      await setDoc(settingsRef, { [settingsField]: arrayUnion(name) }, { merge: true });
      setNewCatName("");
      setSelectedCat(name);
    } catch (err) {
      setError("Couldn't add category: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  async function renameCategory(oldName) {
    const next = editCatValue.trim();
    if (!next || next === oldName) { setEditingCat(null); return; }
    if (existsCat(next, oldName)) { setError(`"${next}" already exists.`); return; }
    setBusy(oldName); setError("");
    try {
      await ensureMaterialized();
      await setDoc(settingsRef, { [settingsField]: arrayRemove(oldName) }, { merge: true });
      await setDoc(settingsRef, { [settingsField]: arrayUnion(next) }, { merge: true });

      // Keep past purchase records and the item catalog consistent with the rename.
      const expSnap = await getDocs(query(collection(db, "expenses"), where("category", "==", oldName)));
      const invSnap = await getDocs(query(collection(db, "inventory"), where("category", "==", oldName)));
      const rows = [
        ...expSnap.docs.filter((d) => Boolean(d.data().qty)),
        ...invSnap.docs,
      ];
      if (rows.length) {
        const batch = writeBatch(db);
        for (const r of rows) batch.update(r.ref, { category: next });
        await batch.commit();
      }

      if (selectedCat === oldName) setSelectedCat(next);
      if (onCategorySync) onCategorySync(oldName, next);
      setEditingCat(null);
    } catch (err) {
      setError("Couldn't rename: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  async function removeCategory(name) {
    const itemCount = inventory.filter((i) => (i.category || "Other") === name).length;
    const ok = await confirmDialog(
      itemCount > 0
        ? `Delete category "${name}"? It has ${itemCount} item${itemCount === 1 ? "" : "s"} — they'll stay in past records but won't be selectable for new purchases.`
        : `Delete category "${name}"?`,
      { title: "Delete category?", confirmText: "Delete", danger: true }
    );
    if (!ok) return;
    setBusy(name); setError("");
    try {
      await ensureMaterialized();
      await setDoc(settingsRef, { [settingsField]: arrayRemove(name) }, { merge: true });
      if (selectedCat === name) {
        const remaining = cats.filter((c) => c !== name);
        setSelectedCat(remaining[0] || "");
      }
      if (onCategorySync) onCategorySync(name, null);
    } catch (err) {
      setError("Couldn't delete: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  // ---- Item CRUD ----
  function openAddItem() {
    setNewItemName("");
    setNewItemUnit(PURCHASE_UNITS[0]);
    setError("");
    setShowAddItem(true);
  }

  async function saveNewItem() {
    const name = newItemName.trim();
    if (!name) return;
    if (existsItem(name)) { setError(`"${name}" already exists in this category.`); return; }
    setBusy("__additem__"); setError("");
    try {
      await addDoc(collection(db, "inventory"), {
        name,
        nameLower: name.toLowerCase(),
        category: selectedCat,
        unit: newItemUnit,
        stock: 0,
        lowThreshold: null,
        shopId: shopId || null,
        createdAt: serverTimestamp(),
      });
      setShowAddItem(false);
    } catch (err) {
      setError("Couldn't add item: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  function startEditItem(i) {
    setEditingItem(i.id);
    setEditItemName(i.name || "");
    setEditItemUnit(i.unit || PURCHASE_UNITS[0]);
    setError("");
  }

  async function saveEditItem(i) {
    const name = editItemName.trim();
    if (!name) return;
    if (existsItem(name, i.id)) { setError(`"${name}" already exists in this category.`); return; }
    setBusy(i.id); setError("");
    try {
      await updateDoc(doc(db, "inventory", i.id), {
        name,
        nameLower: name.toLowerCase(),
        unit: editItemUnit,
      });
      setEditingItem(null);
    } catch (err) {
      setError("Couldn't save: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  async function removeItem(i) {
    const ok = await confirmDialog(
      `Delete "${i.name}" from ${selectedCat}? Past purchase records are unaffected.`,
      { title: "Delete item?", confirmText: "Delete", danger: true }
    );
    if (!ok) return;
    setBusy(i.id); setError("");
    try {
      await deleteDoc(doc(db, "inventory", i.id));
    } catch (err) {
      setError("Couldn't delete: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  return (
    <div className="kiosk-overlay" onClick={() => onClose(selectedCat)}>
      <div className="confirm-modal pim-modal" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-modal-title">Manage Categories &amp; Items</p>

        <label className="label">Category</label>
        <SearchableSelect
          value={selectedCat}
          options={cats.map((c) => ({ value: c, label: c }))}
          onChange={(v) => { setSelectedCat(v); setError(""); }}
        />

        <p className="label" style={{ marginTop: 18 }}>Items in {selectedCat || "—"}</p>
        {items.length > 0 ? (
          <div className="cat-manage-list">
            {items.map((i) => (
              <div className="cat-manage-row pim-item-row" key={i.id}>
                {editingItem === i.id ? (
                  <>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      value={editItemName}
                      autoFocus
                      onChange={(e) => setEditItemName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveEditItem(i); } if (e.key === "Escape") setEditingItem(null); }}
                    />
                    <SearchableSelect
                      className="pim-unit-select"
                      value={editItemUnit}
                      options={PURCHASE_UNITS.map((u) => ({ value: u, label: u }))}
                      onChange={setEditItemUnit}
                    />
                    <div className="row-actions">
                      <button type="button" className="btn-small" disabled={busy === i.id} onClick={() => saveEditItem(i)}>
                        {busy === i.id ? "Saving…" : "Save"}
                      </button>
                      <button type="button" className="link-btn" onClick={() => setEditingItem(null)}>Cancel</button>
                    </div>
                  </>
                ) : (
                  <>
                    <span>{i.name} <span className="muted" style={{ fontWeight: 500 }}>· {i.unit}</span></span>
                    <div className="row-actions">
                      <button type="button" className="link-btn" onClick={() => startEditItem(i)}>Edit</button>
                      <button type="button" className="btn-ghost" disabled={busy === i.id} onClick={() => removeItem(i)}>
                        {busy === i.id ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ margin: "2px 0 4px" }}>No items yet in this category.</p>
        )}

        {showAddItem ? (
          <div className="pim-add-item-form">
            <p className="label" style={{ marginTop: 0 }}>New item in {selectedCat}</p>
            <div className="row" style={{ gap: 10 }}>
              <div style={{ flex: 2, minWidth: 160 }}>
                <input
                  className="input"
                  placeholder="Item name…"
                  value={newItemName}
                  autoFocus
                  onChange={(e) => setNewItemName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveNewItem(); } if (e.key === "Escape") setShowAddItem(false); }}
                />
              </div>
              <div style={{ width: 120 }}>
                <SearchableSelect
                  value={newItemUnit}
                  options={PURCHASE_UNITS.map((u) => ({ value: u, label: u }))}
                  onChange={setNewItemUnit}
                />
              </div>
            </div>
            <div className="row-actions" style={{ marginTop: 10 }}>
              <button type="button" className="btn-small" disabled={busy === "__additem__"} onClick={saveNewItem}>
                {busy === "__additem__" ? "Saving…" : "Save"}
              </button>
              <button type="button" className="link-btn" onClick={() => setShowAddItem(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn-small" disabled={!selectedCat} onClick={openAddItem} style={{ marginTop: 8 }}>
            + Add Item
          </button>
        )}

        <hr className="pim-divider" />

        <p className="label" style={{ marginTop: 0 }}>Categories</p>
        <div className="cat-add-row">
          <input
            className="input"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCategory(); } }}
            placeholder="New category name…"
          />
          <button type="button" className="btn-small" disabled={busy === "__addcat__"} onClick={addCategory}>
            {busy === "__addcat__" ? "Adding…" : "+ Add Category"}
          </button>
        </div>

        {cats.length > 0 && (
          <div className="cat-manage-list" style={{ marginTop: 10 }}>
            {cats.map((c) => (
              <div className="cat-manage-row" key={c}>
                {editingCat === c ? (
                  <>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      value={editCatValue}
                      autoFocus
                      onChange={(e) => setEditCatValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); renameCategory(c); } if (e.key === "Escape") setEditingCat(null); }}
                    />
                    <div className="row-actions">
                      <button type="button" className="btn-small" disabled={busy === c} onClick={() => renameCategory(c)}>
                        {busy === c ? "Saving…" : "Save"}
                      </button>
                      <button type="button" className="link-btn" onClick={() => setEditingCat(null)}>Cancel</button>
                    </div>
                  </>
                ) : (
                  <>
                    <span>{c}{c === selectedCat && <span className="pim-current-tag">viewing</span>}</span>
                    <div className="row-actions">
                      <button type="button" className="link-btn" onClick={() => { setEditingCat(c); setEditCatValue(c); setError(""); }}>Rename</button>
                      <button type="button" className="btn-ghost" disabled={busy === c} onClick={() => removeCategory(c)}>
                        {busy === c ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        {error && <p className="error" style={{ marginTop: 12 }}>⚠️ {error}</p>}

        <div className="confirm-modal-actions" style={{ marginTop: 18 }}>
          <button type="button" className="btn-small" onClick={() => onClose(selectedCat)}>Close</button>
        </div>
      </div>
    </div>
  );
}
