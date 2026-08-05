"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc,
  serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr, tsToDate } from "@/lib/format";
import { matchShop, CAPEX_CATEGORIES, effectiveCategories } from "@/lib/constants";
import { assetDepreciation, portfolioDepreciation } from "@/lib/depreciation";
import { downloadCsv } from "@/lib/csv";
import { buildReportPdf } from "@/lib/pdf";
import { confirmDialog } from "@/lib/confirmDialog";
import { numberGuards } from "@/lib/validation";
import CategoryManager from "@/components/CategoryManager";
import SearchableSelect from "@/components/SearchableSelect";
import {
  validateAttachmentFile, uploadAttachment, deleteAttachment, fmtBytes, describeStorageError,
} from "@/lib/attachments";

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function toDateStr(ts) {
  const d = ts && typeof ts.toDate === "function" ? ts.toDate() : null;
  if (!d) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function CapExPanel({ role, shopId, defaultShopId, shops = [], settings = {} }) {
  const allCats = effectiveCategories(CAPEX_CATEGORIES, settings, "capexCategories");
  const shopName = shops.find((s) => s.id === shopId)?.name || "All shops";
  const isOwner = role === "owner";

  const [all, setAll] = useState([]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState(CAPEX_CATEGORIES[0]);
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayStr());
  const [usefulLifeYears, setUsefulLifeYears] = useState("5");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadNote, setUploadNote] = useState("");
  const [editId, setEditId] = useState(null);
  const [error, setError] = useState("");

  // Bill/receipt attachments — files picked but not yet uploaded (new
  // asset, or added while editing), plus the ones already on the asset
  // being edited (kept vs. marked for removal on save).
  const [pendingFiles, setPendingFiles] = useState([]);
  const [fileError, setFileError] = useState("");
  const [keptAttachments, setKeptAttachments] = useState([]);
  const [removedAttachments, setRemovedAttachments] = useState([]);

  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    return onSnapshot(collection(db, "capexAssets"), (snap) =>
      setAll(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  // If the selected category gets renamed or deleted via Manage, fall back
  // to the first available one instead of leaving a stale/blank selection.
  useEffect(() => {
    if (allCats.length && !allCats.includes(category)) setCategory(allCats[0]);
  }, [allCats]); // eslint-disable-line react-hooks/exhaustive-deps

  const term = search.trim().toLowerCase();
  const assets = all.filter(
    (a) =>
      matchShop(a.shopId, shopId, defaultShopId) &&
      (catFilter === "all" || (a.category || "Other") === catFilter) &&
      (!term || (a.name || "").toLowerCase().includes(term))
  );

  const portfolio = portfolioDepreciation(assets);

  function startEdit(a) {
    setEditId(a.id);
    setName(a.name || "");
    setCategory(a.category || CAPEX_CATEGORIES[0]);
    setQty(a.qty ? String(a.qty) : "");
    setCost(String(a.cost || ""));
    setPurchaseDate(toDateStr(a.purchaseDate) || todayStr());
    setUsefulLifeYears(String(a.usefulLifeYears || 5));
    setNotes(a.notes || "");
    setKeptAttachments(a.attachments || []);
    setRemovedAttachments([]);
    setPendingFiles([]);
    setFileError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null);
    setName(""); setQty(""); setCost(""); setNotes("");
    setKeptAttachments([]); setRemovedAttachments([]); setPendingFiles([]); setFileError("");
  }

  function onPickFiles(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    const errs = [];
    const ok = [];
    for (const f of files) {
      const err = validateAttachmentFile(f);
      if (err) errs.push(err); else ok.push(f);
    }
    setFileError(errs.join(" "));
    if (ok.length) setPendingFiles((prev) => [...prev, ...ok]);
  }

  function removePendingFile(idx) {
    setPendingFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  function removeKeptAttachment(att) {
    setKeptAttachments((prev) => prev.filter((a) => a.path !== att.path));
    setRemovedAttachments((prev) => [...prev, att]);
  }

  async function addAsset(e) {
    e.preventDefault();
    if (!name.trim() || !cost || !usefulLifeYears) return;
    setBusy(true);
    setError("");
    const payload = {
      name: name.trim(),
      category,
      qty: qty ? Number(qty) : null,
      cost: Number(cost),
      usefulLifeYears: Number(usefulLifeYears),
      purchaseDate: Timestamp.fromDate(new Date(purchaseDate + "T12:00:00")),
      notes: notes.trim(),
    };
    try {
      let assetId = editId;
      if (editId) {
        await updateDoc(doc(db, "capexAssets", editId), {
          ...payload,
          attachments: keptAttachments,
          edited: true,
        });
      } else {
        const ref = await addDoc(collection(db, "capexAssets"), {
          ...payload,
          attachments: [],
          shopId: shopId || null,
          createdAt: serverTimestamp(),
        });
        assetId = ref.id;
      }

      if (pendingFiles.length) {
        setUploading(true);
        const uploaded = [];
        for (let i = 0; i < pendingFiles.length; i++) {
          const f = pendingFiles[i];
          setUploadNote(
            (pendingFiles.length > 1 ? `File ${i + 1} of ${pendingFiles.length}: ` : "") + f.name
          );
          uploaded.push(
            await uploadAttachment(f, `capex-bills/${shopId || "_default"}/${assetId}`, setUploadPct)
          );
        }
        const finalAttachments = [...(editId ? keptAttachments : []), ...uploaded];
        await updateDoc(doc(db, "capexAssets", assetId), { attachments: finalAttachments });
        setUploading(false);
        setUploadPct(0);
        setUploadNote("");
      }

      // Clean up any attachments the user removed during this edit — after
      // the doc save succeeds, so a failed save never orphans a live link.
      for (const att of removedAttachments) deleteAttachment(att.path);

      setEditId(null);
      setName(""); setQty(""); setCost(""); setNotes(""); setUsefulLifeYears("5");
      setKeptAttachments([]); setRemovedAttachments([]); setPendingFiles([]); setFileError("");
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("CapEx save failed:", err);
      setUploading(false);
      setUploadPct(0);
      setUploadNote("");
      const code = err?.code || "";
      setError(
        code === "permission-denied"
          ? "Couldn't save — Firestore rules for the new CapEx feature haven't been deployed yet. Run \"firebase deploy --only firestore:rules\" and try again."
          : code.startsWith("storage/") || /timed out/i.test(String(err?.message || ""))
          ? describeStorageError(err)
          : "Couldn't save: " + (err?.message || "unknown error")
      );
    }
    setBusy(false);
  }

  async function remove(a) {
    if (await confirmDialog(`Delete asset "${a.name}" (${inr(a.cost)})?`, { title: "Delete asset?", confirmText: "Delete", danger: true })) {
      await deleteDoc(doc(db, "capexAssets", a.id));
    }
  }

  function exportCsv() {
    const rows = assets.map((a) => {
      const d = assetDepreciation(a);
      return [
        toDateStr(a.purchaseDate),
        a.name || "",
        a.category || "",
        d.cost,
        a.usefulLifeYears || "",
        Math.round(d.monthlyDep),
        Math.round(d.currentValue),
      ];
    });
    downloadCsv(
      "capex-assets-" + todayStr() + ".csv",
      ["Purchase Date", "Asset", "Category", "Cost", "Useful Life (yrs)", "Monthly Depreciation", "Current Value"],
      rows
    );
  }

  function exportPdf() {
    const rows = assets.map((a) => {
      const d = assetDepreciation(a);
      return [
        toDateStr(a.purchaseDate),
        a.name || "",
        a.category || "",
        inr(d.cost),
        (a.usefulLifeYears || "") + " yrs",
        inr(Math.round(d.monthlyDep)),
        inr(Math.round(d.currentValue)),
      ];
    });
    buildReportPdf({
      shopName,
      title: "Asset & Depreciation Report",
      periodLabel: "As of " + new Date().toLocaleDateString("en-IN"),
      totalsLines: [
        "Total Assets: " + inr(portfolio.totalCost) + "   ·   " + portfolio.count + " asset" + (portfolio.count === 1 ? "" : "s"),
        "Monthly Depreciation: " + inr(Math.round(portfolio.totalMonthlyDep)) + "   Remaining Value: " + inr(Math.round(portfolio.totalCurrentValue)),
      ],
      columns: ["Purchase Date", "Asset", "Category", "Cost", "Useful Life", "Monthly Dep.", "Current Value"],
      rows,
      filename: "capex-assets-" + todayStr() + ".pdf",
    });
  }

  // Live depreciation preview for whatever is currently in the form.
  const previewDep = cost && usefulLifeYears
    ? assetDepreciation({ cost: Number(cost), usefulLifeYears: Number(usefulLifeYears), purchaseDate: new Date(purchaseDate + "T12:00:00") })
    : null;

  return (
    <div>
      <div className="summary-grid" style={{ marginBottom: 16 }}>
        <div className="card stat stat2" style={{ "--accent": "#dc2626", "--accent-bg": "#fef2f2" }}>
          <span className="stat-icon">🏗️</span>
          <div className="k">Total Assets</div>
          <div className="v">{inr(portfolio.totalCost)}</div>
          <div className="muted">{portfolio.count} asset{portfolio.count === 1 ? "" : "s"}</div>
        </div>
        <div className="card stat stat2" style={{ "--accent": "#d97706", "--accent-bg": "#fffbeb" }}>
          <span className="stat-icon">📉</span>
          <div className="k">Monthly Depreciation</div>
          <div className="v">{inr(Math.round(portfolio.totalMonthlyDep))}</div>
          <div className="muted">Across all assets</div>
        </div>
        <div className="card stat stat2" style={{ "--accent": "#0f766e", "--accent-bg": "#f0fdfa" }}>
          <span className="stat-icon">💼</span>
          <div className="k">Remaining Book Value</div>
          <div className="v">{inr(Math.round(portfolio.totalCurrentValue))}</div>
          <div className="muted">After depreciation to date</div>
        </div>
      </div>

      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>{editId ? "Edit asset" : "Record a new asset (CapEx)"}</p>
        {editId && (
          <div className="edit-banner">
            <span>✏️ Editing asset</span>
            <button type="button" className="btn-small" onClick={cancelEdit}>Cancel</button>
          </div>
        )}
        <form onSubmit={addAsset} className="row">
          <div style={{ flex: 2, minWidth: 180 }}>
            <label className="label">Asset name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Juicer Machine" required />
          </div>
          <div style={{ flex: 1, minWidth: 150 }}>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 5 }}>
              <label className="label" style={{ marginBottom: 0 }}>Category</label>
              <CategoryManager
                settingsField="capexCategories"
                baseCategories={CAPEX_CATEGORIES}
                settings={settings}
                label="asset categories"
                collectionPath="capexAssets"
                currentValue={category}
                onSelect={setCategory}
              />
            </div>
            <SearchableSelect
              value={category}
              options={allCats.map((c) => ({ value: c, label: c }))}
              onChange={setCategory}
            />
          </div>
          <div style={{ minWidth: 100 }}>
            <label className="label">Quantity (optional)</label>
            <input className="input" type="number" min="1" step="1" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="1" {...numberGuards()} />
          </div>
          <div style={{ minWidth: 130 }}>
            <label className="label">Cost (₹)</label>
            <input className="input" type="number" min="0" step="1" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="50000" required {...numberGuards()} />
          </div>
          <div style={{ minWidth: 150 }}>
            <label className="label">Purchase date</label>
            <input
              className="input"
              type="date"
              value={purchaseDate}
              max={todayStr()}
              onChange={(e) => setPurchaseDate(e.target.value)}
              required
            />
          </div>
          <div style={{ minWidth: 130 }}>
            <label className="label">Useful life (years)</label>
            <input className="input" type="number" min="1" step="1" value={usefulLifeYears} onChange={(e) => setUsefulLifeYears(e.target.value)} placeholder="5" required {...numberGuards()} />
          </div>
          <div style={{ flex: 2, minWidth: 200 }}>
            <label className="label">Notes / supplier (optional)</label>
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Invoice #, supplier name…" />
          </div>
          <div style={{ minWidth: 200 }}>
            <label className="label">Attach bill (optional)</label>
            <label className="btn-small capex-attach-btn">
              📎 {pendingFiles.length || keptAttachments.length ? "Add more" : "Upload"}
              <input type="file" hidden multiple accept=".pdf,.doc,.docx,image/*" onChange={onPickFiles} />
            </label>
            <p className="muted" style={{ fontSize: 11, marginTop: 4 }}>PDF, Word, or image — max 50 MB each</p>
          </div>
          <div style={{ alignSelf: "flex-end" }}>
            <button className="btn" disabled={busy}>
              {uploading ? `Uploading ${uploadPct}%` : busy ? "Saving…" : editId ? "✓ Update" : "Add asset"}
            </button>
          </div>
        </form>
        {uploading && (
          <div className="upload-progress">
            <div className="upload-progress-bar"><span style={{ width: uploadPct + "%" }} /></div>
            <p className="muted" style={{ fontSize: 11.5, marginTop: 5 }}>
              Uploading {uploadNote} — {uploadPct}%
            </p>
          </div>
        )}

        {(keptAttachments.length > 0 || pendingFiles.length > 0) && (
          <div className="capex-attach-preview">
            {keptAttachments.map((att) => (
              <span className="capex-attach-chip" key={att.path}>
                {att.icon || "📎"} {att.name} <span className="muted">({fmtBytes(att.size)})</span>
                <button type="button" className="capex-attach-remove" onClick={() => removeKeptAttachment(att)} title="Remove">✕</button>
              </span>
            ))}
            {pendingFiles.map((f, i) => (
              <span className="capex-attach-chip pending" key={i}>
                📎 {f.name} <span className="muted">({fmtBytes(f.size)}) · not saved yet</span>
                <button type="button" className="capex-attach-remove" onClick={() => removePendingFile(i)} title="Remove">✕</button>
              </span>
            ))}
          </div>
        )}
        {fileError && <p className="error" style={{ marginTop: 8 }}>⚠️ {fileError}</p>}

        {previewDep && (
          <p className="muted" style={{ marginTop: 12 }}>
            📉 Depreciation preview: <b style={{ color: "var(--ink)" }}>{inr(Math.round(previewDep.monthlyDep))}</b> / month
            over {previewDep.usefulMonths} months (straight-line).
          </p>
        )}
        {error && <p className="error">⚠️ {error}</p>}
      </div>

      <div className="card" style={{ margin: "16px 0" }}>
        <div className="filter-bar">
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
            <input className="input" placeholder="🔍 Asset name…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="f row-actions" style={{ alignSelf: "flex-end", flex: "0 0 auto" }}>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportCsv} disabled={assets.length === 0}>⬇ CSV</button>
            <button className="btn-small" style={{ padding: "10px 14px" }} onClick={exportPdf} disabled={assets.length === 0}>🖨️ PDF</button>
          </div>
        </div>
      </div>

      <p className="section-title">Asset depreciation schedule</p>
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="table table-cards">
          <thead>
            <tr>
              <th>Asset</th><th>Category</th><th>Purchase date</th><th>Cost</th>
              <th>Useful life</th><th>Monthly dep.</th><th>Current value</th><th></th>
            </tr>
          </thead>
          <tbody>
            {assets.map((a) => {
              const d = assetDepreciation(a);
              return (
                <tr key={a.id}>
                  <td style={{ fontWeight: 600 }} data-label="" className="tc-title">
                    {a.name}
                    {(a.qty || a.notes) && (
                      <div className="muted" style={{ fontSize: 12 }}>
                        {a.qty ? `Qty: ${a.qty}` : ""}{a.qty && a.notes ? " · " : ""}{a.notes || ""}
                      </div>
                    )}
                    {a.attachments && a.attachments.length > 0 && (
                      <div className="capex-attach-row">
                        {a.attachments.map((att, i) => (
                          <a
                            key={i}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="capex-attach-link"
                            title={att.name}
                          >
                            {att.icon || "📎"} {att.name.length > 20 ? att.name.slice(0, 18) + "…" : att.name}
                          </a>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="muted" data-label="Category">{a.category}</td>
                  <td className="muted" data-label="Purchase date">{tsToDate(a.purchaseDate)?.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) || "—"}</td>
                  <td style={{ fontWeight: 700 }} data-label="Cost">{inr(d.cost)}</td>
                  <td className="muted" data-label="Useful life">{a.usefulLifeYears} yr{a.usefulLifeYears === 1 ? "" : "s"}</td>
                  <td data-label="Monthly dep.">{inr(Math.round(d.monthlyDep))}</td>
                  <td style={{ fontWeight: 700, color: d.fullyDepreciated ? "var(--muted)" : "var(--brand)" }} data-label="Current value">
                    {inr(Math.round(d.currentValue))}
                    {d.fullyDepreciated && <div className="muted" style={{ fontSize: 11, fontWeight: 500 }}>Fully depreciated</div>}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }} className="tc-actions" data-label="">
                    <div className="row-actions">
                      <button className="btn-small" onClick={() => startEdit(a)}>Edit</button>
                      <button className="btn-ghost" onClick={() => remove(a)}>Delete</button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {assets.length === 0 && (
              <tr><td colSpan={8} className="muted">No assets recorded yet — add equipment, furniture, or other long-term purchases above.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
