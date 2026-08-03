"use client";

import { useState } from "react";
import {
  doc, setDoc, arrayUnion, arrayRemove,
  collection, query, where, getDocs, writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { confirmDialog } from "@/lib/confirmDialog";
import { effectiveCategories, categoriesFullFlag } from "@/lib/constants";

// One place to add, rename, and delete categories for any "Category" picker
// in the app (menu items, purchases, expenses, assets — and anything else
// added down the line, since this component doesn't know or care what
// business it's running). Every category shown here — including the
// built-in defaults a shop starts with — can be renamed or removed; the
// first such edit "materializes" the settings field into the full,
// authoritative list (see lib/constants.js effectiveCategories/`Full` flag).
//
// Props:
//   settingsField   — key on settings/app holding the category array
//   baseCategories  — the hardcoded starter list for this picker
//   settings        — the whole settings/app document (read-only here)
//   label           — plural noun shown in the modal title ("expense categories")
//   collectionPath  — Firestore collection to bulk-update on rename (optional)
//   recordFilter    — (docData) => boolean, narrows which docs in that
//                      collection count as "this taxonomy" when two features
//                      share one collection (e.g. purchases vs. plain
//                      expenses both live in "expenses")
//   currentValue    — the category currently selected in the parent form
//   onSelect        — called with the new/renamed name so the parent form
//                      can keep its selection in sync
export default function CategoryManager({
  settingsField,
  baseCategories = [],
  settings = {},
  label = "categories",
  collectionPath,
  recordFilter,
  currentValue,
  onSelect,
}) {
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const list = effectiveCategories(baseCategories, settings, settingsField);
  const flagField = categoriesFullFlag(settingsField);
  const settingsRef = doc(db, "settings", "app");

  function openModal() {
    setNewName("");
    setEditing(null);
    setError("");
    setOpen(true);
  }

  function existsAlready(name, ignoring) {
    return list.some((c) => c !== ignoring && c.toLowerCase() === name.toLowerCase());
  }

  // First edit of a base category turns the settings field into the full,
  // standalone list (instead of "base + whatever's been added") so it can be
  // freely renamed/removed from then on. A no-op once already materialized.
  async function ensureMaterialized() {
    if (settings[flagField]) return;
    await setDoc(settingsRef, { [settingsField]: list, [flagField]: true }, { merge: true });
  }

  async function addCategory() {
    const name = newName.trim();
    if (!name) return;
    if (existsAlready(name)) {
      setError(`"${name}" already exists.`);
      return;
    }
    setBusy("__add__");
    setError("");
    try {
      await ensureMaterialized();
      await setDoc(settingsRef, { [settingsField]: arrayUnion(name) }, { merge: true });
      setNewName("");
      onSelect && onSelect(name);
    } catch (err) {
      setError("Couldn't add: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  async function saveRename(oldName) {
    const next = editValue.trim();
    if (!next || next === oldName) {
      setEditing(null);
      return;
    }
    if (existsAlready(next, oldName)) {
      setError(`"${next}" already exists.`);
      return;
    }
    setBusy(oldName);
    setError("");
    try {
      await ensureMaterialized();
      await setDoc(settingsRef, { [settingsField]: arrayRemove(oldName) }, { merge: true });
      await setDoc(settingsRef, { [settingsField]: arrayUnion(next) }, { merge: true });

      // Keep existing records consistent with the rename, not just the picker.
      if (collectionPath) {
        const snap = await getDocs(query(collection(db, collectionPath), where("category", "==", oldName)));
        const rows = snap.docs.filter((d) => !recordFilter || recordFilter(d.data()));
        if (rows.length) {
          const batch = writeBatch(db);
          for (const r of rows) batch.update(r.ref, { category: next });
          await batch.commit();
        }
      }
      if (onSelect && currentValue === oldName) onSelect(next);
      setEditing(null);
    } catch (err) {
      setError("Couldn't rename: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  async function removeCategory(name) {
    const ok = await confirmDialog(
      `Delete category "${name}"? Existing records keep it, but it won't be selectable for new entries.`,
      { title: "Delete category?", confirmText: "Delete", danger: true }
    );
    if (!ok) return;
    setBusy(name);
    setError("");
    try {
      await ensureMaterialized();
      await setDoc(settingsRef, { [settingsField]: arrayRemove(name) }, { merge: true });
    } catch (err) {
      setError("Couldn't delete: " + (err?.message || "unknown error"));
    }
    setBusy("");
  }

  return (
    <>
      <button type="button" className="link-btn" onClick={openModal}>⚙ Manage</button>
      {open && (
        <div className="kiosk-overlay" onClick={() => setOpen(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <p className="confirm-modal-title">Manage {label}</p>
            <p className="confirm-modal-msg" style={{ marginBottom: 16 }}>
              Add, rename, or remove any category — changes apply everywhere it's used.
            </p>

            <div className="cat-add-row">
              <input
                className="input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCategory(); } }}
                placeholder="New category name…"
              />
              <button type="button" className="btn-small" disabled={busy === "__add__"} onClick={addCategory}>
                {busy === "__add__" ? "Adding…" : "+ Add"}
              </button>
            </div>

            {list.length > 0 ? (
              <div className="cat-manage-list">
                {list.map((c) => (
                  <div className="cat-manage-row" key={c}>
                    {editing === c ? (
                      <>
                        <input
                          className="input"
                          style={{ flex: 1 }}
                          value={editValue}
                          autoFocus
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); saveRename(c); }
                            if (e.key === "Escape") setEditing(null);
                          }}
                        />
                        <div className="row-actions">
                          <button type="button" className="btn-small" disabled={busy === c} onClick={() => saveRename(c)}>
                            {busy === c ? "Saving…" : "Save"}
                          </button>
                          <button type="button" className="link-btn" onClick={() => setEditing(null)}>Cancel</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <span>{c}</span>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => { setEditing(c); setEditValue(c); setError(""); }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn-ghost"
                            disabled={busy === c}
                            onClick={() => removeCategory(c)}
                          >
                            {busy === c ? "Deleting…" : "Delete"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: "2px 0 4px" }}>No categories yet — add one above.</p>
            )}

            {error && <p className="error" style={{ marginTop: 12 }}>⚠️ {error}</p>}

            <div className="confirm-modal-actions" style={{ marginTop: 18 }}>
              <button type="button" className="btn-small" onClick={() => setOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
