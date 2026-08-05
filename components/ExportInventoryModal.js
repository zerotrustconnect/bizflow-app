"use client";

// Export Report — Feature 5. CSV/PDF download plus an "Email report" option
// that downloads the file and opens a pre-filled mailto: draft (see
// lib/inventoryExport.js for why there's no real attachment/send here).
import { useState } from "react";
import { EXPORT_COLUMNS, exportInventoryCsv, exportInventoryPdf, buildInventoryEmailDraft } from "@/lib/inventoryExport";
import { expiryLabel } from "@/lib/expiry";

export default function ExportInventoryModal({ items, stats, shopName, onClose }) {
  const [cols, setCols] = useState(() => Object.fromEntries(EXPORT_COLUMNS.map((c) => [c.key, true])));
  const [filterMode, setFilterMode] = useState("all"); // "all" | "critical" | "expiring"
  const [format, setFormat] = useState("csv"); // "csv" | "pdf"
  const [emailTo, setEmailTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const activeColumns = EXPORT_COLUMNS.filter((c) => cols[c.key]);

  function filteredItems() {
    if (filterMode === "critical") return items.filter((i) => i._status === "critical");
    if (filterMode === "expiring") return items.filter((i) => i._status === "expiring");
    return items;
  }

  function toRows() {
    return filteredItems().map((i) => ({
      name: i.name,
      category: i.category || "",
      stock: Math.round((Number(i.stock) || 0) * 100) / 100,
      unit: i.unit || "",
      reorderPoint: i.lowThreshold ?? "",
      status: i._status,
      expires: i._expiryDate ? expiryLabel(i._expiryDate, i._daysLeft) : "",
      updatedAt: i.updatedAt?.toDate ? i.updatedAt.toDate().toLocaleDateString("en-IN") : "",
    }));
  }

  function doDownload() {
    const rows = toRows();
    if (format === "csv") exportInventoryCsv(rows, shopName, activeColumns);
    else exportInventoryPdf({
      rows, shopName, stats, columns: activeColumns,
      criticalNames: items.filter((i) => i._status === "critical").map((i) => i.name),
      expiringLines: items.filter((i) => i._status === "expiring").map((i) => `${i.name} (${i._daysLeft}d)`),
    });
  }

  async function handleDownload() {
    setErr("");
    if (activeColumns.length === 0) { setErr("Select at least one column."); return; }
    setBusy(true);
    try {
      doDownload();
      onClose();
    } catch (e) {
      setErr(e?.message || "Export failed — please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleEmail() {
    setErr("");
    if (!emailTo.trim()) { setErr("Enter a recipient email address."); return; }
    if (activeColumns.length === 0) { setErr("Select at least one column."); return; }
    setBusy(true);
    try {
      doDownload();
      const url = buildInventoryEmailDraft({
        recipient: emailTo.trim(), format, shopName, stats,
        criticalNames: items.filter((i) => i._status === "critical").map((i) => i.name),
        expiringLines: items.filter((i) => i._status === "expiring").map((i) => `${i.name} (${i._daysLeft}d)`),
      });
      const a = document.createElement("a");
      a.href = url;
      a.click();
      onClose();
    } catch (e) {
      setErr(e?.message || "Couldn't open your email client — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kiosk-overlay" onClick={onClose}>
      <div className="kiosk-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Export inventory</p>

        <p className="label" style={{ marginBottom: 6 }}>Columns to include</p>
        <div className="export-col-grid">
          {EXPORT_COLUMNS.map((c) => (
            <label key={c.key} className="export-col-check">
              <input type="checkbox" checked={!!cols[c.key]} onChange={(e) => setCols((s) => ({ ...s, [c.key]: e.target.checked }))} />
              <span>{c.header}</span>
            </label>
          ))}
        </div>

        <p className="label" style={{ marginTop: 12, marginBottom: 6 }}>Filter</p>
        <select className="input" value={filterMode} onChange={(e) => setFilterMode(e.target.value)} style={{ marginBottom: 12 }}>
          <option value="all">Include all items</option>
          <option value="critical">Only critical items</option>
          <option value="expiring">Only items expiring soon</option>
        </select>

        <p className="label" style={{ marginBottom: 6 }}>Format</p>
        <div className="pay-toggle" style={{ marginBottom: 12 }}>
          <button type="button" className={"pay-btn" + (format === "csv" ? " active-cash" : "")} onClick={() => setFormat("csv")}>📄 CSV</button>
          <button type="button" className={"pay-btn" + (format === "pdf" ? " active-upi" : "")} onClick={() => setFormat("pdf")}>📕 PDF</button>
        </div>

        {err && <p className="error">⚠️ {err}</p>}

        <div className="confirm-modal-actions" style={{ marginBottom: 14 }}>
          <button className="btn-small" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn" onClick={handleDownload} disabled={busy}>{busy ? "Preparing…" : `Download ${format.toUpperCase()}`}</button>
        </div>

        <div className="export-email-row">
          <input
            className="input"
            type="email"
            placeholder="Email report to…"
            value={emailTo}
            onChange={(e) => setEmailTo(e.target.value)}
          />
          <button className="btn-small" onClick={handleEmail} disabled={busy}>Email</button>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
          Downloads the file and opens your email app with the summary filled in — attach the downloaded file before sending.
        </p>
      </div>
    </div>
  );
}
