"use client";

import { useEffect, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import {
  collection, onSnapshot, query, orderBy,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp, writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";
import {
  CATEGORY_OPTIONS, QUANTITY_OPTIONS, NUMBER_OPTIONS, matchShop, sortCategories, quantityOptionsFor, mergeCats,
  effectiveCategories,
} from "@/lib/constants";
import { fileToResizedDataUrl } from "@/lib/image";
import { confirmDialog } from "@/lib/confirmDialog";
import { numberGuards } from "@/lib/validation";
import CategoryManager from "@/components/CategoryManager";
import { downloadTemplate, parseMenuWorkbook } from "@/lib/menuBulkImport";

const BULK_WRITE_CHUNK = 450; // Firestore batches cap at 500 writes

export default function MenuManager({ role, shopId, defaultShopId, shops = [], settings = {} }) {
  const menuCats = effectiveCategories(CATEGORY_OPTIONS, settings, "menuCategories");
  const shopName = shops.find((s) => s.id === shopId)?.name || "";

  const [allItems, setAllItems] = useState([]);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [variant, setVariant] = useState("");
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [taxRate, setTaxRate] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageData, setImageData] = useState("");

  // Bulk upload (text/price/category only — photos stay a per-item tap,
  // same as adding one item manually).
  const [showBulk, setShowBulk] = useState(false);
  const [bulkParsing, setBulkParsing] = useState(false);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkFileName, setBulkFileName] = useState("");
  const [bulkRows, setBulkRows] = useState(null); // parsed rows, or null before a file is picked
  const [bulkDone, setBulkDone] = useState(null); // { added, updated }

  // Column filters
  const [fSearch, setFSearch] = useState("");
  const [fCat, setFCat] = useState("all");
  const [fQty, setFQty] = useState("all");
  const [fStock, setFStock] = useState("all");
  const [fTax, setFTax] = useState("all");

  useEffect(() => {
    const q = query(collection(db, "menuItems"), orderBy("name"));
    return onSnapshot(q, (snap) =>
      setAllItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  const items = allItems.filter((i) => matchShop(i.shopId, shopId, defaultShopId));

  const term = fSearch.trim().toLowerCase();
  const filtered = items.filter((i) => {
    if (term && !(i.name.toLowerCase().includes(term) || (i.description || "").toLowerCase().includes(term))) return false;
    if (fCat !== "all" && (i.category || "Menu") !== fCat) return false;
    if (fQty !== "all" && (i.variant || "") !== fQty) return false;
    if (fStock === "in" && i.available === false) return false;
    if (fStock === "out" && i.available !== false) return false;
    if (fTax === "on" && i.taxEnabled !== true) return false;
    if (fTax === "off" && i.taxEnabled === true) return false;
    return true;
  });
  const groupedCats = sortCategories([...new Set(filtered.map((i) => i.category || "Menu"))]);
  const existingCats = sortCategories([...new Set(items.map((i) => i.category || "Menu"))]);
  const existingQtys = [...new Set(items.map((i) => i.variant).filter(Boolean))];
  const filterCats = mergeCats(menuCats, existingCats.filter(Boolean));
  const filterQtys = [
    ...QUANTITY_OPTIONS,
    ...NUMBER_OPTIONS,
    ...existingQtys.filter((q) => !QUANTITY_OPTIONS.includes(q) && !NUMBER_OPTIONS.includes(q)),
  ];
  const filtersActive = term || fCat !== "all" || fQty !== "all" || fStock !== "all" || fTax !== "all";

  const addQtyOptions = quantityOptionsFor(category);

  function pickCategory(c) {
    setCategory(c);
    if (variant && !quantityOptionsFor(c).includes(variant)) setVariant("");
  }

  async function addItem(e) {
    e.preventDefault();
    if (!name.trim() || !price) return;
    setBusy(true);
    await addDoc(collection(db, "menuItems"), {
      name: name.trim(),
      description: desc.trim(),
      price: Number(price),
      category: category || "Menu",
      variant,
      taxEnabled,
      taxRate: taxRate === "" ? 0 : Number(taxRate),
      image: imageData || "",
      available: true,
      shopId: shopId || null,
      createdAt: serverTimestamp(),
    });
    setName(""); setDesc(""); setPrice(""); setVariant(""); setImageData("");
    setTaxEnabled(false); setTaxRate("");
    setBusy(false);
  }

  async function onPickImage(e, item) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const url = await fileToResizedDataUrl(file);
      if (item) await updateDoc(doc(db, "menuItems", item.id), { image: url });
      else setImageData(url);
    } catch (err) {
      alert(err.message || "Could not process image.");
    }
  }

  async function removeImage(item) {
    await updateDoc(doc(db, "menuItems", item.id), { image: "" });
  }

  function openBulk() {
    setBulkRows(null);
    setBulkFileName("");
    setBulkDone(null);
    setShowBulk(true);
  }

  async function onPickBulkFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setBulkDone(null);
    setBulkParsing(true);
    try {
      const buf = await file.arrayBuffer();
      const rows = await parseMenuWorkbook(buf);
      if (rows.length === 0) {
        alert("Couldn't find any rows in this file — use the downloaded template so the column headers match.");
      } else {
        setBulkFileName(file.name);
        setBulkRows(rows);
      }
    } catch (err) {
      alert("Could not read this file: " + (err.message || err));
    }
    setBulkParsing(false);
  }

  // Existing items in this shop, keyed by lowercase name — decides whether
  // a row updates an existing item or creates a new one.
  const itemsByName = new Map(items.map((i) => [i.name.trim().toLowerCase(), i]));

  async function confirmBulkImport() {
    if (!bulkRows) return;
    const valid = bulkRows.filter((r) => r.errors.length === 0);
    if (valid.length === 0) return;
    setBulkImporting(true);
    let added = 0, updated = 0;
    try {
      for (let i = 0; i < valid.length; i += BULK_WRITE_CHUNK) {
        const batch = writeBatch(db);
        for (const r of valid.slice(i, i + BULK_WRITE_CHUNK)) {
          const existing = itemsByName.get(r.name.toLowerCase());
          const fields = {
            name: r.name,
            description: r.description,
            price: r.price,
            category: r.category,
            variant: r.variant,
            taxEnabled: r.taxEnabled,
            taxRate: r.taxRate,
            available: r.available,
          };
          if (existing) {
            batch.update(doc(db, "menuItems", existing.id), fields);
            updated++;
          } else {
            batch.set(doc(collection(db, "menuItems")), {
              ...fields,
              image: "",
              shopId: shopId || null,
              createdAt: serverTimestamp(),
            });
            added++;
          }
        }
        await batch.commit();
      }
      setBulkDone({ added, updated });
      setBulkRows(null);
    } catch (err) {
      alert(
        "Import failed partway through: " + (err.message || err) +
        "\n\nAny items already written are safe. Fix the issue and re-upload — matching names will update instead of duplicating."
      );
    }
    setBulkImporting(false);
  }

  async function changePrice(item) {
    const next = await promptDialog(`New selling price for ${item.name}:`, { title: "Edit price", defaultValue: item.price, placeholder: "₹", numeric: true, min: 0, step: "0.01" });
    if (next === null) return;
    const n = Number(next);
    if (isNaN(n) || n < 0) return alert("Enter a valid price.");
    await updateDoc(doc(db, "menuItems", item.id), { price: n });
  }

  async function setVariantFor(item, v) {
    await updateDoc(doc(db, "menuItems", item.id), { variant: v });
  }

  async function toggleTax(item) {
    if (item.taxEnabled) {
      await updateDoc(doc(db, "menuItems", item.id), { taxEnabled: false });
    } else {
      const rate = await promptDialog(`Tax rate % for ${item.name}:`, { title: "Set tax rate", defaultValue: item.taxRate || 5, placeholder: "%", numeric: true, min: 0, step: "0.1" });
      if (rate === null) return;
      await updateDoc(doc(db, "menuItems", item.id), {
        taxEnabled: true,
        taxRate: Number(rate) || 0,
      });
    }
  }

  async function toggleStock(item) {
    await updateDoc(doc(db, "menuItems", item.id), {
      available: item.available === false,
    });
  }

  async function remove(item) {
    if (await confirmDialog(`Delete "${item.name}" from the menu?`, { title: "Delete menu item?", confirmText: "Delete", danger: true })) {
      await deleteDoc(doc(db, "menuItems", item.id));
    }
  }

  function renderRow(i) {
    const qtyOpts = quantityOptionsFor(i.category || "Menu");
    return (
      <tr key={i.id}>
        <td style={{ fontWeight: 600 }} data-label="" className="tc-title">
          <div className="row" style={{ gap: 10, flexWrap: "nowrap", alignItems: "center" }}>
            {i.image && <img className="admin-thumb" src={i.image} alt="" />}
            <div style={{ minWidth: 0 }}>
              <div style={{ whiteSpace: "nowrap" }}>{i.name}</div>
              {i.description && <div className="muted" style={{ fontSize: 12.5, fontWeight: 400 }}>{i.description}</div>}
              <div className="row-actions" style={{ marginTop: 3, flexWrap: "nowrap", gap: 10 }}>
                <label className="link-btn">
                  {i.image ? "Change" : "Add photo"}
                  <input type="file" accept="image/*" hidden onChange={(e) => onPickImage(e, i)} />
                </label>
                {i.image && (
                  <button type="button" className="link-btn" onClick={() => removeImage(i)}>Remove</button>
                )}
              </div>
            </div>
          </div>
        </td>
        <td data-label="Quantity">
          <SearchableSelect
            className="menu-row-select-sm"
            value={i.variant || ""}
            options={[
              { value: "", label: "—" },
              ...qtyOpts.map((q) => ({ value: q, label: q })),
              ...(i.variant && !qtyOpts.includes(i.variant) ? [{ value: i.variant, label: i.variant }] : []),
            ]}
            onChange={(v) => setVariantFor(i, v)}
          />
        </td>
        <td data-label="Category">
          <SearchableSelect
            className="menu-row-select-md"
            value={i.category || ""}
            options={[
              ...(i.category && !menuCats.includes(i.category) ? [{ value: i.category, label: `${i.category} (old)` }] : []),
              ...menuCats.map((c) => ({ value: c, label: c })),
            ]}
            onChange={async (v) => {
              await updateDoc(doc(db, "menuItems", i.id), { category: v });
            }}
          />
        </td>
        <td data-label="Price">
          <div className="row-actions">
            <span style={{ fontWeight: 700 }}>{inr(i.price)}</span>
            <button className="btn-small" onClick={() => changePrice(i)}>Edit</button>
          </div>
        </td>
        <td data-label="Tax">
          <button className="btn-small" onClick={() => toggleTax(i)}>
            {i.taxEnabled ? (i.taxRate || 0) + "% ✓" : "Off"}
          </button>
        </td>
        <td data-label="Stock">
          <div className="row-actions">
            <span className={"badge" + (i.available === false ? " off" : "")}>
              {i.available === false ? "Out of stock" : "In stock"}
            </span>
            <button className="btn-small" onClick={() => toggleStock(i)}>
              {i.available === false ? "Restock" : "Out"}
            </button>
          </div>
        </td>
        <td className="tc-actions" data-label=""><button className="btn-ghost" onClick={() => remove(i)}>Delete</button></td>
      </tr>
    );
  }

  return (
    <div>
      <div className="card">
        <div className="dash-card-head" style={{ marginBottom: 4 }}>
          <p className="section-title" style={{ margin: 0 }}>Add menu item</p>
          <button type="button" className="bulk-upload-btn" onClick={openBulk}>
            <span className="bulk-upload-btn-icon">📤</span>
            <span>
              <span className="bulk-upload-btn-title">Bulk Upload</span>
              <span className="bulk-upload-btn-sub">Add many items at once</span>
            </span>
          </button>
        </div>
        <form onSubmit={addItem}>
          <div className="row" style={{ marginBottom: 10 }}>
            <div style={{ flex: 2, minWidth: 150 }}>
              <label className="label">Item name *</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Masala Chai" required />
            </div>
            <div style={{ flex: 2, minWidth: 160 }}>
              <label className="label">Description (optional)</label>
              <input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Fresh, made to order" />
            </div>
            <div style={{ flex: 1.6, minWidth: 240 }}>
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 5 }}>
                <label className="label" style={{ marginBottom: 0 }}>Category *</label>
                <CategoryManager
                  settingsField="menuCategories"
                  baseCategories={CATEGORY_OPTIONS}
                  settings={settings}
                  label="menu categories"
                  collectionPath="menuItems"
                  currentValue={category}
                  onSelect={pickCategory}
                />
              </div>
              <SearchableSelect
                value={category}
                placeholder="Select category"
                options={menuCats.map((c) => ({ value: c, label: c }))}
                onChange={pickCategory}
              />
            </div>
            <div style={{ width: 150 }}>
              <label className="label">Quantity</label>
              <SearchableSelect
                value={variant}
                placeholder="Select quantity"
                options={addQtyOptions.map((q) => ({ value: q, label: q }))}
                onChange={setVariant}
              />
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1, minWidth: 100 }}>
              <label className="label">Selling price (₹) *</label>
              <input className="input" type="number" min="0" step="0.5" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="15" required {...numberGuards()} />
            </div>
            <div style={{ minWidth: 180 }}>
              <label className="label">Photo (optional)</label>
              <div className="row" style={{ gap: 8 }}>
                {imageData && <img className="img-preview" src={imageData} alt="preview" />}
                <label className="btn-small" style={{ cursor: "pointer" }}>
                  {imageData ? "Change" : "📷 Upload"}
                  <input type="file" accept="image/*" hidden onChange={(e) => onPickImage(e, null)} />
                </label>
                {imageData && (
                  <button type="button" className="btn-ghost" onClick={() => setImageData("")}>✕</button>
                )}
              </div>
            </div>
            <div style={{ minWidth: 120 }}>
              <label className="label">Tax</label>
              <div className="switch-row" style={{ padding: "6px 0" }}>
                <input type="checkbox" checked={taxEnabled} onChange={(e) => setTaxEnabled(e.target.checked)} />
                <input
                  className="input"
                  type="number" min="0" max="28" step="0.1"
                  style={{ width: 90 }}
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  placeholder="% rate"
                  disabled={!taxEnabled}
                  {...numberGuards()}
                />
              </div>
            </div>
            <div style={{ alignSelf: "flex-end" }}>
              <button className="btn" disabled={busy}>Add item</button>
            </div>
          </div>
        </form>
      </div>

      <p className="section-title">
        Menu ({filtered.length}{filtersActive ? " of " + items.length : ""} items{shopId ? " in this shop" : ""})
      </p>
      <div className="card" style={{ overflowX: "auto" }}>
        <div className="filter-bar">
          <div className="f">
            <label className="label">Search item</label>
            <input className="input" placeholder="🔍 Name or description…" value={fSearch} onChange={(e) => setFSearch(e.target.value)} />
          </div>
          <div className="f">
            <label className="label">Category</label>
            <SearchableSelect
              value={fCat}
              options={[{ value: "all", label: "All categories" }, ...filterCats.map((c) => ({ value: c, label: c }))]}
              onChange={setFCat}
            />
          </div>
          <div className="f">
            <label className="label">Quantity</label>
            <SearchableSelect
              value={fQty}
              options={[{ value: "all", label: "All quantities" }, ...filterQtys.map((q) => ({ value: q, label: q }))]}
              onChange={setFQty}
            />
          </div>
          <div className="f">
            <label className="label">Stock</label>
            <SearchableSelect
              value={fStock}
              options={[
                { value: "all", label: "All" },
                { value: "in", label: "In stock" },
                { value: "out", label: "Out of stock" },
              ]}
              onChange={setFStock}
            />
          </div>
          <div className="f">
            <label className="label">Tax</label>
            <SearchableSelect
              value={fTax}
              options={[
                { value: "all", label: "All" },
                { value: "on", label: "Tax on" },
                { value: "off", label: "Tax off" },
              ]}
              onChange={setFTax}
            />
          </div>
          {filtersActive && (
            <button
              className="btn-small"
              style={{ alignSelf: "flex-end", padding: "10px 14px" }}
              onClick={() => { setFSearch(""); setFCat("all"); setFQty("all"); setFStock("all"); setFTax("all"); }}
            >
              Clear
            </button>
          )}
        </div>

        <table className="table table-cards">
          <thead>
            <tr><th>Item</th><th>Quantity</th><th>Category</th><th>Price</th><th>Tax</th><th>Stock</th><th></th></tr>
          </thead>
          <tbody>
            {groupedCats.map((cat) => (
              [
                <tr key={"h-" + cat}>
                  <td colSpan={7} className="cat-row">{cat}</td>
                </tr>,
                ...filtered.filter((i) => (i.category || "Menu") === cat).map(renderRow),
              ]
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={7} className="muted">No items match. {items.length === 0 ? "Add your first item above." : "Try clearing filters."}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {showBulk && (
        <div className="kiosk-overlay" onClick={() => !bulkImporting && setShowBulk(false)}>
          <div className="confirm-modal shop-modal bulk-modal" onClick={(e) => e.stopPropagation()}>
            <div className="bulk-modal-head">
              <span className="bulk-modal-icon">📤</span>
              <div>
                <p className="confirm-modal-title" style={{ margin: 0 }}>Bulk Upload Menu Items</p>
                <p className="muted" style={{ margin: "4px 0 0" }}>
                  Add or update many items at once — name, description, category, quantity, price, tax and
                  stock status. Photos stay a per-item tap, from the list below, after this.
                </p>
              </div>
            </div>

            {bulkDone ? (
              <div className="bulk-success">
                <span className="bulk-success-icon">🎉</span>
                <p className="bulk-success-title">All set!</p>
                <p className="bulk-success-msg">
                  {bulkDone.added > 0 && <>{bulkDone.added} new item{bulkDone.added === 1 ? "" : "s"} added</>}
                  {bulkDone.added > 0 && bulkDone.updated > 0 && " and "}
                  {bulkDone.updated > 0 && <>{bulkDone.updated} existing item{bulkDone.updated === 1 ? "" : "s"} updated</>}
                  {bulkDone.added === 0 && bulkDone.updated === 0 && "Nothing to import."}.
                </p>
                <p className="muted" style={{ marginTop: 4 }}>
                  Next: tap &quot;Add photo&quot; on any item below to give it a picture.
                </p>
              </div>
            ) : (
              <>
                <div className="bulk-steps">
                  <div className="bulk-step">
                    <span className="bulk-step-num">1</span>
                    <div>
                      <p className="bulk-step-title">Download the template</p>
                      <button type="button" className="btn-small" onClick={() => downloadTemplate(menuCats, shopName)}>
                        ⬇ Download template
                      </button>
                    </div>
                  </div>
                  <div className="bulk-step">
                    <span className="bulk-step-num">2</span>
                    <div>
                      <p className="bulk-step-title">Fill it in, then choose the file</p>
                      <label className="btn-small" style={{ cursor: "pointer" }}>
                        {bulkParsing ? "Reading…" : "📄 Choose file"}
                        <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={onPickBulkFile} disabled={bulkParsing || bulkImporting} />
                      </label>
                      {bulkFileName && <span className="muted" style={{ marginLeft: 10 }}>📎 {bulkFileName}</span>}
                    </div>
                  </div>
                </div>

                {bulkRows && (() => {
                  const errorRows = bulkRows.filter((r) => r.errors.length > 0);
                  const validRows = bulkRows.filter((r) => r.errors.length === 0);
                  const newCount = validRows.filter((r) => !itemsByName.has(r.name.toLowerCase())).length;
                  const updateCount = validRows.length - newCount;
                  return (
                    <div className="bulk-step" style={{ marginTop: 4 }}>
                      <span className="bulk-step-num">3</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p className="bulk-step-title">Review &amp; import</p>
                        <div className="bulk-summary-chips">
                          <span className="bulk-chip new">🆕 {newCount} new</span>
                          <span className="bulk-chip update">🔁 {updateCount} update</span>
                          {errorRows.length > 0 && <span className="bulk-chip error">⚠️ {errorRows.length} skipped</span>}
                        </div>
                        <div className="bulk-preview-wrap">
                          <table className="table">
                            <thead>
                              <tr><th>Row</th><th>Name</th><th>Category</th><th>Qty</th><th>Price</th><th>Status</th></tr>
                            </thead>
                            <tbody>
                              {bulkRows.map((r) => (
                                <tr key={r.rowNumber}>
                                  <td>{r.rowNumber}</td>
                                  <td>{r.name || <span className="muted">—</span>}</td>
                                  <td>{r.category}</td>
                                  <td>{r.variant || "—"}</td>
                                  <td>{inr(r.price)}</td>
                                  <td>
                                    {r.errors.length > 0 ? (
                                      <span className="error" style={{ margin: 0, fontSize: 12.5 }}>⚠️ {r.errors.join("; ")}</span>
                                    ) : itemsByName.has(r.name.toLowerCase()) ? (
                                      <span className="bulk-status update">Will update</span>
                                    ) : (
                                      <span className="bulk-status new">New</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <button
                          type="button"
                          className="btn"
                          style={{ width: "100%", marginTop: 14 }}
                          disabled={bulkImporting || validRows.length === 0}
                          onClick={confirmBulkImport}
                        >
                          {bulkImporting ? "Importing…" : `✓ Import ${validRows.length} item(s)`}
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </>
            )}

            <div className="confirm-modal-actions" style={{ marginTop: 18 }}>
              <button type="button" className="btn-small" disabled={bulkImporting} onClick={() => setShowBulk(false)}>
                {bulkDone ? "Close" : "Cancel"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
