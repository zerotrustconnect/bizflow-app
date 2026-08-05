"use client";

import { useEffect, useState } from "react";
import {
  collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy, serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";
import { matchShop } from "@/lib/constants";
import { confirmDialog } from "@/lib/confirmDialog";
import { numberGuards, nonNegativeOrNull, nonNegativeOrZero } from "@/lib/validation";
import { parsePhone, formatPhone, isValidPhone, DEFAULT_DIAL } from "@/lib/phone";
import PhoneField from "@/components/PhoneField";

function blankForm() {
  return {
    name: "", contactPerson: "",
    mobileDial: DEFAULT_DIAL, mobileNumber: "",
    whatsappDial: DEFAULT_DIAL, whatsappNumber: "",
    email: "",
    address: "", productsSupplied: "", creditPeriodDays: "", outstandingAmount: "",
    rating: "0", remarks: "",
  };
}

function Stars({ value }) {
  const n = Number(value) || 0;
  return (
    <span className="vendor-stars" aria-label={n + " out of 5 stars"}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={i <= n ? "on" : ""}>★</span>
      ))}
    </span>
  );
}

function VendorFormModal({ vendor, shopId, onClose }) {
  const mobileParsed = parsePhone(vendor?.mobile);
  const whatsappParsed = parsePhone(vendor?.whatsapp);
  const [form, setForm] = useState(
    vendor
      ? {
          name: vendor.name || "",
          contactPerson: vendor.contactPerson || "",
          mobileDial: mobileParsed.dial,
          mobileNumber: mobileParsed.number,
          whatsappDial: vendor.whatsapp ? whatsappParsed.dial : DEFAULT_DIAL,
          whatsappNumber: whatsappParsed.number,
          email: vendor.email || "",
          address: vendor.address || "",
          productsSupplied: (vendor.productsSupplied || []).join(", "),
          creditPeriodDays: vendor.creditPeriodDays != null ? String(vendor.creditPeriodDays) : "",
          outstandingAmount: vendor.outstandingAmount != null ? String(vendor.outstandingAmount) : "",
          rating: vendor.rating != null ? String(vendor.rating) : "0",
          remarks: vendor.remarks || "",
        }
      : blankForm()
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function save() {
    if (!form.name.trim()) {
      setError("Vendor name is required.");
      return;
    }
    if (!form.mobileNumber.trim()) {
      setError("Mobile number is required.");
      return;
    }
    if (!isValidPhone(form.mobileDial, form.mobileNumber)) {
      setError("Enter a valid mobile number.");
      return;
    }
    if (!isValidPhone(form.whatsappDial, form.whatsappNumber)) {
      setError("Enter a valid WhatsApp number.");
      return;
    }
    setBusy(true);
    setError("");
    const payload = {
      name: form.name.trim(),
      contactPerson: form.contactPerson.trim(),
      mobile: formatPhone(form.mobileDial, form.mobileNumber),
      whatsapp: formatPhone(form.whatsappDial, form.whatsappNumber),
      email: form.email.trim(),
      address: form.address.trim(),
      productsSupplied: form.productsSupplied.split(",").map((s) => s.trim()).filter(Boolean),
      creditPeriodDays: nonNegativeOrNull(form.creditPeriodDays),
      outstandingAmount: nonNegativeOrZero(form.outstandingAmount),
      rating: Math.min(5, Math.max(0, Number(form.rating) || 0)),
      remarks: form.remarks.trim(),
    };
    try {
      if (vendor) {
        await updateDoc(doc(db, "vendors", vendor.id), payload);
      } else {
        await addDoc(collection(db, "vendors"), {
          ...payload,
          shopId: shopId || null,
          createdAt: serverTimestamp(),
        });
      }
      onClose();
    } catch (err) {
      setError("Couldn't save: " + (err?.message || "unknown error"));
    }
    setBusy(false);
  }

  return (
    <div className="kiosk-overlay" onClick={onClose}>
      <div className="confirm-modal shop-modal" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-modal-title">{vendor ? "Edit Vendor" : "Add Vendor"}</p>

        <div className="pim-flow-grid">
          <div className="pim-field">
            <label className="label">Vendor Name *</label>
            <input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="pim-field">
            <label className="label">Contact Person</label>
            <input className="input" value={form.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} />
          </div>
          <div className="pim-field-phone">
            <PhoneField
              label="Mobile Number"
              required
              dial={form.mobileDial}
              number={form.mobileNumber}
              onDialChange={(d) => set("mobileDial", d)}
              onNumberChange={(n) => set("mobileNumber", n)}
            />
          </div>
          <div className="pim-field-phone">
            <PhoneField
              label="WhatsApp Number"
              dial={form.whatsappDial}
              number={form.whatsappNumber}
              onDialChange={(d) => set("whatsappDial", d)}
              onNumberChange={(n) => set("whatsappNumber", n)}
            />
          </div>
          <div className="pim-field">
            <label className="label">Email</label>
            <input className="input" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
          </div>
          <div className="pim-field">
            <label className="label">Address</label>
            <input className="input" value={form.address} onChange={(e) => set("address", e.target.value)} />
          </div>
          <div className="pim-field">
            <label className="label">Products Supplied</label>
            <input className="input" placeholder="Comma-separated, e.g. Fruits, Milk" value={form.productsSupplied} onChange={(e) => set("productsSupplied", e.target.value)} />
          </div>
          <div className="pim-field-sm">
            <label className="label">Credit Period (days)</label>
            <input
              className="input" type="number" min="0" step="1"
              value={form.creditPeriodDays} onChange={(e) => set("creditPeriodDays", e.target.value)}
              {...numberGuards()}
            />
          </div>
          <div className="pim-field-sm">
            <label className="label">Outstanding Amount (₹)</label>
            <input
              className="input" type="number" min="0" step="0.01"
              value={form.outstandingAmount} onChange={(e) => set("outstandingAmount", e.target.value)}
              {...numberGuards()}
            />
          </div>
          <div className="pim-field-sm">
            <label className="label">Vendor Rating</label>
            <input
              className="input" type="number" min="0" max="5" step="1"
              value={form.rating} onChange={(e) => set("rating", e.target.value)}
              {...numberGuards()}
            />
          </div>
          <div className="pim-field" style={{ flexBasis: "100%" }}>
            <label className="label">Remarks</label>
            <input className="input" value={form.remarks} onChange={(e) => set("remarks", e.target.value)} />
          </div>
        </div>

        {error && <p className="error">⚠️ {error}</p>}

        <div className="confirm-modal-actions" style={{ marginTop: 18 }}>
          <button type="button" className="btn-small" onClick={onClose}>Cancel</button>
          <button type="button" className="btn" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save Vendor"}
          </button>
        </div>
      </div>
    </div>
  );
}

function VendorRow({ vendor, purchaseSummary, onEdit, onDelete }) {
  return (
    <tr>
      <td data-label="" className="tc-title">
        <p className="vendor-name" style={{ fontSize: 14.5 }}>{vendor.name}</p>
        {vendor.contactPerson && <p className="muted" style={{ margin: 0 }}>{vendor.contactPerson}</p>}
        {vendor.productsSupplied?.length > 0 && (
          <div className="vendor-chips" style={{ marginTop: 6, marginBottom: 0 }}>
            {vendor.productsSupplied.map((p) => (
              <span className="pim-chip" key={p}>{p}</span>
            ))}
          </div>
        )}
      </td>
      <td data-label="Rating"><Stars value={vendor.rating} /></td>
      <td data-label="Contact">
        <div className="contact-btn-row">
          {vendor.mobile && <a className="contact-btn" href={`tel:${vendor.mobile.replace(/\s+/g, "")}`}><span>📞</span> Call</a>}
          {vendor.whatsapp && (
            <a className="contact-btn" href={`https://wa.me/${vendor.whatsapp.replace(/[^0-9]/g, "")}`} target="_blank" rel="noreferrer">
              <span>💬</span> WhatsApp
            </a>
          )}
          {vendor.email && <a className="contact-btn" href={`mailto:${vendor.email}`}><span>📧</span> Email</a>}
        </div>
      </td>
      <td data-label="Outstanding">
        <span className={(vendor.outstandingAmount || 0) > 0 ? "vendor-stat-value red" : undefined}>
          {inr(vendor.outstandingAmount || 0)}
        </span>
      </td>
      <td data-label="Credit period">{vendor.creditPeriodDays != null ? vendor.creditPeriodDays + " days" : "—"}</td>
      <td data-label="Purchase history">
        {purchaseSummary.count > 0 ? `${purchaseSummary.count} · ${inr(purchaseSummary.total)}` : "No purchases yet"}
      </td>
      <td data-label="Address">
        {vendor.address || "—"}
        {vendor.remarks && <p className="muted" style={{ margin: "4px 0 0" }}>📝 {vendor.remarks}</p>}
      </td>
      <td className="tc-actions" data-label="">
        <div className="row-actions">
          <button type="button" className="link-btn" onClick={onEdit}>Edit</button>
          <button type="button" className="btn-ghost" onClick={onDelete}>Delete</button>
        </div>
      </td>
    </tr>
  );
}

export default function VendorsPanel({ shopId, defaultShopId }) {
  const [vendors, setVendors] = useState([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null);

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, "vendors"), orderBy("name")), (snap) =>
      setVendors(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return unsub;
  }, []);

  // Purchases don't record a vendor yet (that's a future integration — see
  // CLIENTS.md / the Purchases screen), so there's nothing to summarize
  // client-side without reading the entire expenses collection for every
  // vendor. Once a purchase doc gains a vendorId field, wire a scoped query
  // (where("vendorId", "==", vendor.id)) in here instead of this stub.
  function purchaseSummaryFor() {
    return { count: 0, total: 0 };
  }

  async function removeVendor(v) {
    const ok = await confirmDialog(`Delete vendor "${v.name}"? This cannot be undone.`, {
      title: "Delete vendor?", confirmText: "Delete", danger: true,
    });
    if (!ok) return;
    await deleteDoc(doc(db, "vendors", v.id));
  }

  const shopVendors = vendors.filter((v) => matchShop(v.shopId, shopId, defaultShopId));
  const term = search.trim().toLowerCase();
  const shown = shopVendors.filter(
    (v) =>
      !term ||
      v.name?.toLowerCase().includes(term) ||
      v.contactPerson?.toLowerCase().includes(term) ||
      (v.productsSupplied || []).some((p) => p.toLowerCase().includes(term))
  );

  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <input
          className="input"
          style={{ maxWidth: 320 }}
          placeholder="🔍 Search vendors…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button type="button" className="btn" onClick={() => { setEditingVendor(null); setShowForm(true); }}>
          + Add Vendor
        </button>
      </div>

      {shown.length === 0 && (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            {shopVendors.length === 0 ? "No vendors yet — add your first supplier." : "No vendors match your search."}
          </p>
        </div>
      )}

      {shown.length > 0 && (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table table-cards">
            <thead>
              <tr>
                <th>Vendor</th><th>Rating</th><th>Contact</th><th>Outstanding</th>
                <th>Credit period</th><th>Purchase history</th><th>Address</th><th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((v) => (
                <VendorRow
                  key={v.id}
                  vendor={v}
                  purchaseSummary={purchaseSummaryFor(v.id)}
                  onEdit={() => { setEditingVendor(v); setShowForm(true); }}
                  onDelete={() => removeVendor(v)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showForm && (
        <VendorFormModal vendor={editingVendor} shopId={shopId} onClose={() => setShowForm(false)} />
      )}
    </div>
  );
}
