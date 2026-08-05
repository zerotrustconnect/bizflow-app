"use client";

import { useRef, useState } from "react";
import { downloadImportTemplate, parseInventoryFile, applyInventoryImport } from "@/lib/inventoryImport";

export default function ImportInventoryModal({ items, shopId, onClose, onDone }) {
  const [rows, setRows] = useState(null); // parsed preview rows, or null before a file is picked
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");
  const fileRef = useRef(null);

  async function onPickFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setErr("");
    setResult(null);
    setParsing(true);
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseInventoryFile(buf, items);
      if (parsed.length === 0) {
        setErr("No rows found — make sure the file matches the template columns.");
      } else {
        setRows(parsed);
        setFileName(file.name);
      }
    } catch (e2) {
      setErr("Could not read this file: " + (e2.message || e2));
    }
    setParsing(false);
  }

  const validRows = rows ? rows.filter((r) => r.errors.length === 0) : [];
  const errorRows = rows ? rows.filter((r) => r.errors.length > 0) : [];
  const newCount = validRows.filter((r) => r.isNew).length;
  const updateCount = validRows.length - newCount;

  async function confirmImport() {
    setImporting(true);
    setErr("");
    try {
      const res = await applyInventoryImport(rows, shopId);
      setResult(res);
      setRows(null);
      onDone && onDone();
    } catch (e2) {
      setErr("Import failed partway through: " + (e2.message || e2) + " Already-written rows are safe — re-running the import will just update them again.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="kiosk-overlay" onClick={importing ? undefined : onClose}>
      <div className="kiosk-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Import inventory</p>

        {!rows && !result && (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              Upload a CSV or Excel file with columns: Item Name, Category, Unit, Current Stock, Reorder Point,
              Supplier, Notes. Items are matched by name — existing items get their stock/details updated,
              new names are added.
            </p>
            <div className="row" style={{ marginBottom: 12 }}>
              <button className="btn-small" onClick={downloadImportTemplate}>⬇ Download template</button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="input"
              onChange={onPickFile}
              disabled={parsing}
            />
            {parsing && <p className="muted">Reading file…</p>}
            {err && <p className="error">⚠️ {err}</p>}
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={onClose}>Cancel</button>
            </div>
          </>
        )}

        {rows && (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              {fileName} — {newCount} new item{newCount === 1 ? "" : "s"}, {updateCount} update{updateCount === 1 ? "" : "s"}
              {errorRows.length > 0 ? `, ${errorRows.length} row${errorRows.length === 1 ? "" : "s"} skipped (errors)` : ""}
            </p>
            <div style={{ overflowX: "auto", maxHeight: 320, overflowY: "auto" }}>
              <table className="table">
                <thead><tr><th>Row</th><th>Item</th><th>Stock</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td>{r.rowNumber}</td>
                      <td>{r.name || "—"}</td>
                      <td>{r.stock} {r.unit}</td>
                      <td>
                        {r.errors.length > 0 ? (
                          <span className="error" style={{ marginTop: 0 }}>{r.errors.join("; ")}</span>
                        ) : r.isNew ? (
                          <span style={{ color: "var(--green)" }}>New</span>
                        ) : (
                          <span className="muted">Update ({r.existingStock} → {r.stock})</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {err && <p className="error">⚠️ {err}</p>}
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={() => setRows(null)} disabled={importing}>← Back</button>
              <button className="btn" onClick={confirmImport} disabled={importing || validRows.length === 0}>
                {importing ? "Importing…" : `Import ${validRows.length} item${validRows.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </>
        )}

        {result && (
          <div className="fix-stock-success">
            <div className="fix-stock-success-icon">✓</div>
            <p><strong>Import complete</strong></p>
            <p className="muted">{result.created} item{result.created === 1 ? "" : "s"} added, {result.updated} updated.</p>
            <div className="confirm-modal-actions">
              <button className="btn" onClick={onClose}>Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
