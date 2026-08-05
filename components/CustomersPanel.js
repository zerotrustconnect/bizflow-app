"use client";

import { useEffect, useState } from "react";
import {
  collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy, serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";
import { matchShop } from "@/lib/constants";
import { confirmDialog } from "@/lib/confirmDialog";
import { numberGuards, nonNegativeOrZero } from "@/lib/validation";
import { parsePhone, formatPhone, isValidPhone, DEFAULT_DIAL } from "@/lib/phone";
import PhoneField from "@/components/PhoneField";

function blankForm() {
  return {
    name: "",
    mobileDial: DEFAULT_DIAL, mobileNumber: "",
    whatsappDial: DEFAULT_DIAL, whatsappNumber: "",
    email: "", address: "", outstandingAmount: "", remarks: "",
  };
}

function CustomerFormModal({ customer, shopId, onClose }) {
  const mobileParsed = parsePhone(customer?.mobile);
  const whatsappParsed = parsePhone(customer?.whatsapp);
  const [form, setForm] = useState(
    customer
      ? {
          name: customer.name || "",
          mobileDial: mobileParsed.dial,
          mobileNumber: mobileParsed.number,
          whatsappDial: customer.whatsapp ? whatsappParsed.dial : DEFAULT_DIAL,
          whatsappNumber: whatsappParsed.number,
          email: customer.email || "",
          address: customer.address || "",
          outstandingAmount: customer.outstandingAmount != null ? String(customer.outstandingAmount) : "",
          remarks: customer.remarks || "",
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
      setError("Customer name is required.");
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
      mobile: formatPhone(form.mobileDial, form.mobileNumber),
      whatsapp: formatPhone(form.whatsappDial, form.whatsappNumber),
      email: form.email.trim(),
      address: form.address.trim(),
      outstandingAmount: nonNegativeOrZero(form.outstandingAmount),
      remarks: form.remarks.trim(),
    };
    try {
      if (customer) {
        await updateDoc(doc(db, "customers", customer.id), payload);
      } else {
        await addDoc(collection(db, "customers"), {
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
        <p className="confirm-modal-title">{customer ? "Edit Customer" : "Add Customer"}</p>

        <div className="pim-flow-grid">
          <div className="pim-field">
            <label className="label">Customer Name *</label>
            <input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} />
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
          <div className="pim-field-sm">
            <label className="label">Outstanding Amount (₹)</label>
            <input
              className="input" type="number" min="0" step="0.01"
              value={form.outstandingAmount} onChange={(e) => set("outstandingAmount", e.target.value)}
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
            {busy ? "Saving…" : "Save Customer"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CustomerRow({ customer, onEdit, onDelete }) {
  return (
    <tr>
      <td data-label="" className="tc-title">
        <p className="vendor-name" style={{ fontSize: 14.5 }}>{customer.name}</p>
      </td>
      <td data-label="Contact">
        <div className="contact-btn-row">
          {customer.mobile && <a className="contact-btn" href={`tel:${customer.mobile.replace(/\s+/g, "")}`}><span>📞</span> Call</a>}
          {customer.whatsapp && (
            <a className="contact-btn" href={`https://wa.me/${customer.whatsapp.replace(/[^0-9]/g, "")}`} target="_blank" rel="noreferrer">
              <span>💬</span> WhatsApp
            </a>
          )}
          {customer.email && <a className="contact-btn" href={`mailto:${customer.email}`}><span>📧</span> Email</a>}
        </div>
      </td>
      <td data-label="Outstanding">
        <span className={(customer.outstandingAmount || 0) > 0 ? "vendor-stat-value red" : undefined}>
          {inr(customer.outstandingAmount || 0)}
        </span>
      </td>
      <td data-label="Address">
        {customer.address || "—"}
        {customer.remarks && <p className="muted" style={{ margin: "4px 0 0" }}>📝 {customer.remarks}</p>}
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

export default function CustomersPanel({ shopId, defaultShopId }) {
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, "customers"), orderBy("name")), (snap) =>
      setCustomers(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return unsub;
  }, []);

  async function removeCustomer(c) {
    const ok = await confirmDialog(`Delete customer "${c.name}"? This cannot be undone.`, {
      title: "Delete customer?", confirmText: "Delete", danger: true,
    });
    if (!ok) return;
    await deleteDoc(doc(db, "customers", c.id));
  }

  const shopCustomers = customers.filter((c) => matchShop(c.shopId, shopId, defaultShopId));
  const term = search.trim().toLowerCase();
  const shown = shopCustomers.filter(
    (c) => !term || c.name?.toLowerCase().includes(term) || c.mobile?.includes(term)
  );

  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <input
          className="input"
          style={{ maxWidth: 320 }}
          placeholder="🔍 Search customers…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button type="button" className="btn" onClick={() => { setEditingCustomer(null); setShowForm(true); }}>
          + Add Customer
        </button>
      </div>

      {shown.length === 0 && (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            {shopCustomers.length === 0 ? "No customers yet — add your first one." : "No customers match your search."}
          </p>
        </div>
      )}

      {shown.length > 0 && (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="table table-cards">
            <thead>
              <tr><th>Customer</th><th>Contact</th><th>Outstanding</th><th>Address</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <CustomerRow
                  key={c.id}
                  customer={c}
                  onEdit={() => { setEditingCustomer(c); setShowForm(true); }}
                  onDelete={() => removeCustomer(c)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showForm && (
        <CustomerFormModal customer={editingCustomer} shopId={shopId} onClose={() => setShowForm(false)} />
      )}
    </div>
  );
}
