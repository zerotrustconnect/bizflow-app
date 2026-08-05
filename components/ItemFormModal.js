"use client";

// Feature 7 (Quick Add Item) and the More-menu "Edit Item Details" action
// share this same form — the only difference is whether Current Stock is
// editable (only on add; once an item exists, stock changes go through
// Log Usage / Adjust Stock / Reconcile so there's always a history entry).
import { useState } from "react";
import { addDoc, collection, doc, updateDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { PURCHASE_CATEGORIES, PURCHASE_UNITS } from "@/lib/constants";
import { numberGuards, nonNegativeOrZero } from "@/lib/validation";

export default function ItemFormModal({ mode = "add", item, shopId, categories = [], onClose, onSaved }) {
  const isEdit = mode === "edit";
  const [name, setName] = useState(item?.name || "");
  const [category, setCategory] = useState(item?.category || "");
  const [unit, setUnit] = useState(item?.unit || "");
  const [stock, setStock] = useState(item?.stock ?? "0");
  const [reorderPoint, setReorderPoint] = useState(item?.lowThreshold ?? "");
  const [supplier, setSupplier] = useState(item?.supplier || "");
  const [notes, setNotes] = useState(item?.notes || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const categoryOptions = [...new Set([...(categories || []), ...PURCHASE_CATEGORIES])].sort((a, b) => a.localeCompare(b));

  function validate() {
    if (name.trim().length < 2) return "Item name required (2-50 characters).";
    if (!category.trim()) return "Category is required.";
    if (!unit.trim()) return "Unit is required.";
    if (!isEdit) {
      const s = Number(stock);
      if (isNaN(s) || s < 0) return "Current stock must be 0 or positive.";
    }
    if (reorderPoint !== "" && (isNaN(Number(reorderPoint)) || Number(reorderPoint) < 0)) {
      return "Reorder point must be 0 or positive.";
    }
    return "";
  }

  async function save() {
    const v = validate();
    if (v) { setErr(v); return; }
    setErr("");
    setBusy(true);
    try {
      if (isEdit) {
        await updateDoc(doc(db, "inventory", item.id), {
          name: name.trim(),
          category: category.trim(),
          unit: unit.trim(),
          lowThreshold: reorderPoint === "" ? null : Number(reorderPoint),
          supplier: supplier.trim(),
          notes: notes.trim(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, "inventory"), {
          name: name.trim(),
          category: category.trim(),
          unit: unit.trim(),
          stock: nonNegativeOrZero(stock),
          lowThreshold: reorderPoint === "" ? null : Number(reorderPoint),
          supplier: supplier.trim(),
          notes: notes.trim(),
          favorite: false,
          shopId: shopId || null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      onSaved && onSaved();
      onClose();
    } catch (e) {
      setErr(e?.message || "Something went wrong — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kiosk-overlay" onClick={onClose}>
      <div className="kiosk-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <p className="section-title" style={{ marginTop: 0 }}>{isEdit ? "Edit item" : "Add new item"}</p>

        <label className="label">Item name</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Apple" style={{ marginBottom: 10 }} autoFocus />

        <div className="row" style={{ marginBottom: 10 }}>
          <div style={{ flex: 1, minWidth: 160 }}>
            <label className="label">Category</label>
            <input className="input" list="inv-category-options" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Fruit" />
            <datalist id="inv-category-options">
              {categoryOptions.map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
          <div style={{ flex: 1, minWidth: 120 }}>
            <label className="label">Unit</label>
            <input className="input" list="inv-unit-options" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. kg" />
            <datalist id="inv-unit-options">
              {PURCHASE_UNITS.map((u) => <option key={u} value={u} />)}
            </datalist>
          </div>
        </div>

        <div className="row" style={{ marginBottom: 10 }}>
          {!isEdit && (
            <div style={{ flex: 1, minWidth: 120 }}>
              <label className="label">Current stock</label>
              <input className="input" type="number" min="0" step="0.01" inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} {...numberGuards()} />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 120 }}>
            <label className="label">Reorder point (optional)</label>
            <input className="input" type="number" min="0" step="0.01" inputMode="decimal" value={reorderPoint} onChange={(e) => setReorderPoint(e.target.value)} placeholder="Alert threshold" {...numberGuards()} />
          </div>
        </div>

        <label className="label">Supplier (optional)</label>
        <input className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)} style={{ marginBottom: 10 }} />

        <label className="label">Notes (optional)</label>
        <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ marginBottom: 10 }} />

        {err && <p className="error">⚠️ {err}</p>}

        <div className="confirm-modal-actions">
          <button className="btn-small" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : isEdit ? "Save changes" : "Add item"}</button>
        </div>
      </div>
    </div>
  );
}
