"use client";

import { useEffect, useState } from "react";
import {
  collection, onSnapshot, query, orderBy,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";
import {
  CATEGORY_OPTIONS, QUANTITY_OPTIONS, NUMBER_OPTIONS, matchShop, sortCategories, quantityOptionsFor, mergeCats,
  effectiveCategories,
} from "@/lib/constants";
import { fileToResizedDataUrl } from "@/lib/image";
import { confirmDialog } from "@/lib/confirmDialog";
import CategoryManager from "@/components/CategoryManager";

export default function MenuManager({ role, shopId, defaultShopId, settings = {} }) {
  const menuCats = effectiveCategories(CATEGORY_OPTIONS, settings, "menuCategories");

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

  async function changePrice(item) {
    const next = await promptDialog(`New selling price for ${item.name}:`, { title: "Edit price", defaultValue: item.price, placeholder: "₹" });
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
      const rate = await promptDialog(`Tax rate % for ${item.name}:`, { title: "Set tax rate", defaultValue: item.taxRate || 5, placeholder: "%" });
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
          <select
            className="input"
            style={{ width: 92, padding: "7px 6px" }}
            value={i.variant || ""}
            onChange={(e) => setVariantFor(i, e.target.value)}
          >
            <option value="">—</option>
            {qtyOpts.map((q) => <option key={q} value={q}>{q}</option>)}
            {i.variant && !qtyOpts.includes(i.variant) && (
              <option value={i.variant}>{i.variant}</option>
            )}
          </select>
        </td>
        <td data-label="Category">
          <select
            className="input"
            style={{ width: 200, padding: "8px 10px" }}
            value={i.category || ""}
            onChange={async (e) => {
              await updateDoc(doc(db, "menuItems", i.id), { category: e.target.value });
            }}
          >
            {i.category && !menuCats.includes(i.category) && (
              <option value={i.category}>{i.category} (old)</option>
            )}
            {menuCats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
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
        <p className="section-title" style={{ marginTop: 0 }}>Add menu item</p>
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
              <select
                className="input"
                value={category}
                onChange={(e) => pickCategory(e.target.value)}
                required
              >
                <option value="">Select category</option>
                {menuCats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div style={{ width: 150 }}>
              <label className="label">Quantity</label>
              <select className="input" value={variant} onChange={(e) => setVariant(e.target.value)}>
                <option value="">Select quantity</option>
                {addQtyOptions.map((q) => <option key={q} value={q}>{q}</option>)}
              </select>
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1, minWidth: 100 }}>
              <label className="label">Selling price (₹) *</label>
              <input className="input" type="number" min="0" step="0.5" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="15" required />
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
            <select className="input" value={fCat} onChange={(e) => setFCat(e.target.value)}>
              <option value="all">All categories</option>
              {filterCats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="f">
            <label className="label">Quantity</label>
            <select className="input" value={fQty} onChange={(e) => setFQty(e.target.value)}>
              <option value="all">All quantities</option>
              {filterQtys.map((q) => <option key={q} value={q}>{q}</option>)}
            </select>
          </div>
          <div className="f">
            <label className="label">Stock</label>
            <select className="input" value={fStock} onChange={(e) => setFStock(e.target.value)}>
              <option value="all">All</option>
              <option value="in">In stock</option>
              <option value="out">Out of stock</option>
            </select>
          </div>
          <div className="f">
            <label className="label">Tax</label>
            <select className="input" value={fTax} onChange={(e) => setFTax(e.target.value)}>
              <option value="all">All</option>
              <option value="on">Tax on</option>
              <option value="off">Tax off</option>
            </select>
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
    </div>
  );
}
