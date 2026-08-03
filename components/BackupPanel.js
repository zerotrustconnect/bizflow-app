"use client";

import { useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  collection, doc, getDocs, getDoc, setDoc, writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { BACKUP_COLLECTIONS, SETTINGS_BACKUP, docToRow, rowToDoc } from "@/lib/backup";
import { confirmDialog } from "@/lib/confirmDialog";

const LAST_BACKUP_KEY = "bizflow-last-backup";
const WRITE_CHUNK = 450; // Firestore batches cap at 500 writes

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function daysAgoLabel(ts) {
  if (!ts) return "never";
  const days = Math.floor((Date.now() - ts) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return days + " days ago";
}

export default function BackupPanel() {
  const [exporting, setExporting] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState(null); // { collections:[...], settingsRow, fileName }
  const [overwrite, setOverwrite] = useState(false);
  const [importDone, setImportDone] = useState(null);
  const [lastBackup, setLastBackup] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    const v = typeof window !== "undefined" ? Number(localStorage.getItem(LAST_BACKUP_KEY)) : 0;
    setLastBackup(v || null);
  }, []);

  async function handleExport() {
    setExporting(true);
    try {
      const wb = XLSX.utils.book_new();
      for (const cfg of BACKUP_COLLECTIONS) {
        const snap = await getDocs(collection(db, cfg.collectionPath));
        const rows = snap.docs.map((d) => docToRow(cfg, d.id, d.data()));
        const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}], {
          header: cfg.columns.map((c) => c.header),
        });
        XLSX.utils.book_append_sheet(wb, ws, cfg.label.slice(0, 31));
      }
      const settingsSnap = await getDoc(doc(db, "settings", "app"));
      const settingsRow = settingsSnap.exists() ? docToRow(SETTINGS_BACKUP, "app", settingsSnap.data()) : {};
      const settingsWs = XLSX.utils.json_to_sheet([settingsRow], {
        header: SETTINGS_BACKUP.columns.map((c) => c.header),
      });
      XLSX.utils.book_append_sheet(wb, settingsWs, SETTINGS_BACKUP.label.slice(0, 31));

      XLSX.writeFile(wb, "bizflow-backup-" + todayStr() + ".xlsx");
      const now = Date.now();
      localStorage.setItem(LAST_BACKUP_KEY, String(now));
      setLastBackup(now);
    } catch (e) {
      alert("Export failed: " + (e.message || e));
    }
    setExporting(false);
  }

  async function onPickFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setImportDone(null);
    setParsing(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const collections = [];
      for (const cfg of BACKUP_COLLECTIONS) {
        const ws = wb.Sheets[cfg.label.slice(0, 31)];
        const rawRows = ws ? XLSX.utils.sheet_to_json(ws, { defval: "" }) : [];
        const parsed = rawRows
          .map((r) => rowToDoc(cfg, r))
          .filter((p) => p.id || Object.values(p.data).some((v) => v !== "" && v !== null && v !== 0 && v !== false));

        const existingIds = new Set((await getDocs(collection(db, cfg.collectionPath))).docs.map((d) => d.id));
        const rows = parsed.map((p) => ({ ...p, isNew: !(p.id && existingIds.has(p.id)) }));
        const newCount = rows.filter((r) => r.isNew).length;
        collections.push({
          key: cfg.key,
          label: cfg.label,
          collectionPath: cfg.collectionPath,
          rows,
          newCount,
          existingCount: rows.length - newCount,
        });
      }
      let settingsRow = null;
      const settingsWs = wb.Sheets[SETTINGS_BACKUP.label.slice(0, 31)];
      if (settingsWs) {
        const rows = XLSX.utils.sheet_to_json(settingsWs, { defval: "" });
        if (rows[0]) settingsRow = rows[0];
      }
      const totalRows = collections.reduce((s, c) => s + c.rows.length, 0);
      if (totalRows === 0 && !settingsRow) {
        alert("Couldn't find any recognisable data in this file — make sure it's a backup file exported from this app's Settings page.");
        setParsing(false);
        return;
      }
      setPreview({ collections, settingsRow, fileName: file.name });
    } catch (e) {
      alert("Could not read this file: " + (e.message || e));
    }
    setParsing(false);
  }

  async function writeRows(collectionPath, rows) {
    for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
      const batch = writeBatch(db);
      for (const r of rows.slice(i, i + WRITE_CHUNK)) {
        const ref = r.id ? doc(db, collectionPath, r.id) : doc(collection(db, collectionPath));
        batch.set(ref, r.data);
      }
      await batch.commit();
    }
  }

  async function confirmImport() {
    if (!preview) return;
    const totalNew = preview.collections.reduce((s, c) => s + c.newCount, 0);
    const totalExisting = preview.collections.reduce((s, c) => s + c.existingCount, 0);
    const msg = overwrite
      ? `This will add ${totalNew} new record(s) and OVERWRITE ${totalExisting} existing record(s) with the backup's version. This can't be undone. Continue?`
      : `This will add ${totalNew} new record(s). ${totalExisting} record(s) already exist and will be left untouched (skipped). Continue?`;
    if (!(await confirmDialog(msg, { title: "Import backup?", confirmText: overwrite ? "Import & overwrite" : "Import", danger: overwrite }))) return;

    setImporting(true);
    try {
      for (const col of preview.collections) {
        const rows = col.rows.filter((r) => r.isNew || overwrite);
        if (rows.length) await writeRows(col.collectionPath, rows);
      }
      if (preview.settingsRow) {
        const { data } = rowToDoc(SETTINGS_BACKUP, preview.settingsRow);
        await setDoc(doc(db, "settings", "app"), data, { merge: true });
      }
      setImportDone({ totalNew, totalExisting: overwrite ? totalExisting : 0, skipped: overwrite ? 0 : totalExisting });
      setPreview(null);
    } catch (e) {
      alert(
        "Import failed partway through: " + (e.message || e) +
        "\n\nAny records already written are safe — you can re-run the import; matching IDs will be skipped automatically."
      );
    }
    setImporting(false);
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <p className="section-title" style={{ marginTop: 0 }}>Backup &amp; restore</p>
      <p className="muted" style={{ marginTop: 0 }}>
        Download a full backup (Sales, Purchases &amp; Expenses, Inventory, Menu Items, Shops, Settings) as
        one Excel file. Custom item photos and shop logos aren&apos;t included in the file — the sheets tell
        you which records had one so you know what to re-upload after a restore.
      </p>

      <div className="row" style={{ alignItems: "center", gap: 12, marginBottom: 14 }}>
        <button className="btn" onClick={handleExport} disabled={exporting}>
          {exporting ? "Preparing…" : "⬇ Download backup"}
        </button>
        <span className="muted">Last backup: {daysAgoLabel(lastBackup)}</span>
      </div>

      <p className="label" style={{ marginBottom: 4 }}>Restore from a backup file</p>
      <p className="muted" style={{ marginTop: 0 }}>
        Records are matched by their original ID — importing the same file twice never creates duplicates.
        You&apos;ll see a preview before anything is written.
      </p>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx"
        className="input"
        style={{ maxWidth: 320 }}
        onChange={onPickFile}
        disabled={parsing || importing}
      />
      {parsing && <p className="muted">Reading file…</p>}

      {preview && (
        <div className="kiosk-overlay" onClick={() => !importing && setPreview(null)}>
          <div className="kiosk-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
            <p className="section-title" style={{ marginTop: 0 }}>Restore preview — {preview.fileName}</p>
            <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>Sheet</th><th>New</th><th>Already exists</th></tr></thead>
              <tbody>
                {preview.collections.map((c) => (
                  <tr key={c.key}>
                    <td>{c.label}</td>
                    <td>{c.newCount}</td>
                    <td>{c.existingCount}</td>
                  </tr>
                ))}
                {preview.settingsRow && (
                  <tr><td>Settings</td><td colSpan={2} className="muted">will be merged in</td></tr>
                )}
              </tbody>
            </table>
            </div>
            <div className="row" style={{ margin: "12px 0", alignItems: "center" }}>
              <input
                type="checkbox"
                id="overwrite-toggle"
                checked={overwrite}
                onChange={(e) => setOverwrite(e.target.checked)}
              />
              <label htmlFor="overwrite-toggle">
                Overwrite records that already exist with the backup&apos;s version (default: skip them and keep what&apos;s currently in the app)
              </label>
            </div>
            <button className="btn" style={{ width: "100%" }} disabled={importing} onClick={confirmImport}>
              {importing ? "Restoring…" : "✓ Restore now"}
            </button>
            <button className="btn-small" style={{ width: "100%", marginTop: 8 }} disabled={importing} onClick={() => setPreview(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {importDone && (
        <p style={{ color: "var(--green)", fontWeight: 600, marginTop: 10 }}>
          Restore complete — {importDone.totalNew} new record(s) added
          {importDone.totalExisting ? `, ${importDone.totalExisting} overwritten` : ""}
          {importDone.skipped ? `, ${importDone.skipped} already-existing record(s) left untouched` : ""}.
        </p>
      )}
    </div>
  );
}
