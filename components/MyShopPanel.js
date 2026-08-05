"use client";

import { useState } from "react";
import { doc, addDoc, updateDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { fileToResizedDataUrl } from "@/lib/image";
import SearchableSelect from "@/components/SearchableSelect";
import { BUSINESS_TYPES, INDIAN_STATES, WEEK_DAYS, defaultShopHours } from "@/lib/constants";
import { to12h, todayKey, openNowInfo } from "@/lib/hours";
import { numberGuards } from "@/lib/validation";
import { parsePhone, formatPhone, isValidPhone, DEFAULT_DIAL } from "@/lib/phone";
import PhoneField from "@/components/PhoneField";

// ---------- small helpers ----------

function fullAddress(a) {
  if (!a) return "";
  return [a.doorNo, a.building, a.street, a.area, a.landmark, a.city, a.state, a.pincode]
    .filter(Boolean)
    .join(", ");
}

function cityArea(a) {
  if (!a) return "";
  return [a.area, a.city].filter(Boolean).join(", ");
}

// ---------- Business Quick Info card (read-only) ----------

function QuickInfoCard({ shop, onEdit }) {
  const open = openNowInfo(shop.hours);
  return (
    <div className="card shop-quick-card">
      <div className="shop-quick-head">
        {shop.logo ? (
          <img className="shop-quick-logo" src={shop.logo} alt="" />
        ) : (
          <span className="shop-quick-logo shop-quick-logo-ph">🏪</span>
        )}
        <p className="shop-quick-name">{shop.name || "Unnamed shop"}</p>
      </div>
      <div className="shop-quick-lines">
        {shop.ownerName && <p>👤 Owner: {shop.ownerName}</p>}
        {shop.mobile && <p>📞 {shop.mobile}</p>}
        {shop.email && <p>📧 {shop.email}</p>}
        {cityArea(shop.address) && <p>📍 {cityArea(shop.address)}</p>}
        <p className={open.open ? "shop-open-now" : "shop-closed-now"}>🕒 {open.label}</p>
      </div>
      <div className="shop-quick-badges">
        {shop.gstEnabled && <span className="shop-badge">⭐ GST Enabled</span>}
        {shop.fssai && <span className="shop-badge">⭐ FSSAI Verified</span>}
        {shop.upiId && <span className="shop-badge">⭐ UPI Available</span>}
      </div>
      <button type="button" className="btn" style={{ marginTop: 14 }} onClick={onEdit}>
        ✏️ Edit Shop Details
      </button>
    </div>
  );
}

// ---------- Shop Details display card (read-only) ----------

function DetailRow({ label, value }) {
  if (!value) return null;
  return (
    <div className="shop-detail-row">
      <span className="shop-detail-label">{label}</span>
      <span className="shop-detail-value">{value}</span>
    </div>
  );
}

function DetailsCard({ shop, onEdit }) {
  const addr = shop.address || {};
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="dash-card-head">
        <p className="section-title" style={{ margin: 0 }}>🏪 My Shop</p>
        <button type="button" className="btn-small" onClick={onEdit}>✏️ Edit</button>
      </div>

      <DetailRow label="Business Name" value={shop.name} />
      <DetailRow label="Business Type" value={shop.businessType} />
      <DetailRow label="Owner" value={shop.ownerName} />
      <DetailRow label="Manager" value={shop.managerName} />
      <DetailRow label="Mobile" value={shop.mobile} />
      <DetailRow label="Alternate Mobile" value={shop.altMobile} />
      <DetailRow label="WhatsApp" value={shop.whatsapp} />
      <DetailRow label="Email" value={shop.email} />
      <DetailRow label="Website" value={shop.website} />
      <DetailRow label="GSTIN" value={shop.gstin} />
      <DetailRow label="FSSAI License" value={shop.fssai} />
      <DetailRow label="PAN" value={shop.pan} />
      <DetailRow label="MSME Number" value={shop.msme} />
      <DetailRow label="UPI ID" value={shop.upiId} />
      <DetailRow
        label="Business Hours"
        value={shop.hours ? `${to12h(shop.hours[todayKey()]?.open)} – ${to12h(shop.hours[todayKey()]?.close)} (today)` : ""}
      />

      {fullAddress(addr) && (
        <div className="shop-detail-row">
          <span className="shop-detail-label">Address</span>
          <span className="shop-detail-value shop-address-block">
            {[addr.doorNo, addr.building].filter(Boolean).join(", ")}
            {addr.street && <><br />{addr.street}</>}
            {addr.area && <><br />{addr.area}</>}
            {addr.landmark && <><br />{addr.landmark}</>}
            <br />
            {[addr.city, addr.state].filter(Boolean).join(", ")} {addr.pincode}
          </span>
        </div>
      )}

      {shop.mapsLink && (
        <div className="shop-detail-row">
          <span className="shop-detail-label">Google Maps Location</span>
          <a className="shop-detail-value" href={shop.mapsLink} target="_blank" rel="noreferrer">
            📍 Open in Maps ↗
          </a>
        </div>
      )}
    </div>
  );
}

// ---------- Contact quick-action buttons ----------

function ContactButtons({ shop }) {
  const buttons = [
    shop.mobile && { label: "Call", icon: "📞", href: `tel:${shop.mobile.replace(/\s+/g, "")}` },
    shop.whatsapp && { label: "WhatsApp", icon: "💬", href: `https://wa.me/${shop.whatsapp.replace(/[^0-9]/g, "")}` },
    shop.email && { label: "Email", icon: "📧", href: `mailto:${shop.email}` },
    shop.mapsLink && { label: "Open Maps", icon: "📍", href: shop.mapsLink },
    shop.website && { label: "Website", icon: "🌐", href: /^https?:\/\//.test(shop.website) ? shop.website : `https://${shop.website}` },
  ].filter(Boolean);

  if (buttons.length === 0) return null;

  return (
    <div className="contact-btn-row">
      {buttons.map((b) => (
        <a key={b.label} className="contact-btn" href={b.href} target="_blank" rel="noreferrer">
          <span>{b.icon}</span> {b.label}
        </a>
      ))}
    </div>
  );
}

// ---------- Edit form modal (also used from Settings tab) ----------

function Field({ label, children, small }) {
  return (
    <div className={small ? "pim-field-sm" : "pim-field"}>
      <label className="label">{label}</label>
      {children}
    </div>
  );
}

// Collapsible section wrapper for the (long) shop details form — only the
// first section is open by default, the rest expand on demand.
function Section({ title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="shop-section">
      <button type="button" className="shop-section-title" onClick={() => setOpen((v) => !v)}>
        <span>{title}</span>
        <span className="shop-section-chevron">{open ? "▾" : "▸"}</span>
      </button>
      {open && <div className="shop-section-body">{children}</div>}
    </div>
  );
}

export function ShopDetailsModal({ shop, shopId, onClose }) {
  const s = shop || {};
  const a = s.address || {};
  const mobileParsed = parsePhone(s.mobile);
  const altMobileParsed = parsePhone(s.altMobile);
  const whatsappParsed = parsePhone(s.whatsapp);
  const [form, setForm] = useState({
    name: s.name || "",
    businessType: s.businessType || "",
    ownerName: s.ownerName || "",
    managerName: s.managerName || "",
    mobileDial: mobileParsed.dial,
    mobileNumber: mobileParsed.number,
    altMobileDial: s.altMobile ? altMobileParsed.dial : DEFAULT_DIAL,
    altMobileNumber: altMobileParsed.number,
    whatsappDial: s.whatsapp ? whatsappParsed.dial : DEFAULT_DIAL,
    whatsappNumber: whatsappParsed.number,
    email: s.email || "",
    website: s.website || "",
    doorNo: a.doorNo || "",
    building: a.building || "",
    street: a.street || "",
    area: a.area || "",
    landmark: a.landmark || "",
    city: a.city || "",
    state: a.state || "",
    country: a.country || "India",
    pincode: a.pincode || "",
    mapsLink: s.mapsLink || "",
    gstin: s.gstin || "",
    fssai: s.fssai || "",
    pan: s.pan || "",
    msme: s.msme || "",
    upiId: s.upiId || "",
    bankName: s.bankName || "",
    accountNumber: s.accountNumber || "",
    ifsc: s.ifsc || "",
    qrImage: s.qrImage || "",
    hours: s.hours || defaultShopHours(),
    holidayNotes: s.holidayNotes || "",
    facebook: s.social?.facebook || "",
    instagram: s.social?.instagram || "",
    youtube: s.social?.youtube || "",
    twitter: s.social?.twitter || "",
    linkedin: s.social?.linkedin || "",
    logo: s.logo || "",
    banner: s.banner || "",
    gstEnabled: s.gstEnabled === true,
    gstPercent: s.gstPercent != null ? String(s.gstPercent) : "",
    invoicePrefix: s.invoicePrefix || "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }
  function setDay(key, patch) {
    setForm((f) => ({ ...f, hours: { ...f.hours, [key]: { ...f.hours[key], ...patch } } }));
  }

  async function onPickImage(e, field, maxDim) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const url = await fileToResizedDataUrl(file, maxDim, 0.75);
      set(field, url);
    } catch (err) {
      setError(err.message || "Could not process image.");
    }
  }

  async function save() {
    if (!form.name.trim()) {
      setError("Shop name is required.");
      return;
    }
    if (!isValidPhone(form.mobileDial, form.mobileNumber)) {
      setError("Enter a valid mobile number.");
      return;
    }
    if (!isValidPhone(form.altMobileDial, form.altMobileNumber)) {
      setError("Enter a valid alternate mobile number.");
      return;
    }
    if (!isValidPhone(form.whatsappDial, form.whatsappNumber)) {
      setError("Enter a valid WhatsApp number.");
      return;
    }
    setBusy(true);
    setError("");
    const patch = {
      name: form.name.trim(),
      businessType: form.businessType,
      ownerName: form.ownerName,
      managerName: form.managerName,
      mobile: formatPhone(form.mobileDial, form.mobileNumber),
      altMobile: formatPhone(form.altMobileDial, form.altMobileNumber),
      whatsapp: formatPhone(form.whatsappDial, form.whatsappNumber),
      email: form.email,
      website: form.website,
      address: {
        doorNo: form.doorNo, building: form.building, street: form.street,
        area: form.area, landmark: form.landmark, city: form.city,
        state: form.state, country: form.country, pincode: form.pincode,
      },
      mapsLink: form.mapsLink,
      gstin: form.gstin,
      fssai: form.fssai,
      pan: form.pan,
      msme: form.msme,
      upiId: form.upiId,
      bankName: form.bankName,
      accountNumber: form.accountNumber,
      ifsc: form.ifsc,
      qrImage: form.qrImage,
      hours: form.hours,
      holidayNotes: form.holidayNotes,
      social: {
        facebook: form.facebook, instagram: form.instagram, youtube: form.youtube,
        twitter: form.twitter, linkedin: form.linkedin,
      },
      logo: form.logo,
      banner: form.banner,
      gstEnabled: form.gstEnabled,
      gstPercent: form.gstPercent === "" ? null : Number(form.gstPercent),
      invoicePrefix: form.invoicePrefix,
    };
    try {
      if (shopId) {
        await updateDoc(doc(db, "shops", shopId), patch);
      } else {
        await addDoc(collection(db, "shops"), { ...patch, createdAt: serverTimestamp() });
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
        <p className="confirm-modal-title">Shop Details</p>

        <Section title="Business Information" defaultOpen>
          <div className="pim-flow-grid">
            <Field label="Shop Name *"><input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
            <Field label="Business Type">
              <SearchableSelect value={form.businessType} options={BUSINESS_TYPES} onChange={(v) => set("businessType", v)} placeholder="Select type" />
            </Field>
            <Field label="Owner Name"><input className="input" value={form.ownerName} onChange={(e) => set("ownerName", e.target.value)} /></Field>
            <Field label="Manager Name"><input className="input" value={form.managerName} onChange={(e) => set("managerName", e.target.value)} /></Field>
            <div className="pim-field-phone">
              <PhoneField
                label="Mobile Number"
                dial={form.mobileDial}
                number={form.mobileNumber}
                onDialChange={(d) => set("mobileDial", d)}
                onNumberChange={(n) => set("mobileNumber", n)}
              />
            </div>
            <div className="pim-field-phone">
              <PhoneField
                label="Alternate Mobile"
                dial={form.altMobileDial}
                number={form.altMobileNumber}
                onDialChange={(d) => set("altMobileDial", d)}
                onNumberChange={(n) => set("altMobileNumber", n)}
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
            <Field label="Email Address"><input className="input" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></Field>
            <Field label="Website"><input className="input" value={form.website} onChange={(e) => set("website", e.target.value)} /></Field>
          </div>
        </Section>

        <Section title="Address">
          <div className="pim-flow-grid">
            <Field label="Door Number" small><input className="input" value={form.doorNo} onChange={(e) => set("doorNo", e.target.value)} /></Field>
            <Field label="Building Name"><input className="input" value={form.building} onChange={(e) => set("building", e.target.value)} /></Field>
            <Field label="Street"><input className="input" value={form.street} onChange={(e) => set("street", e.target.value)} /></Field>
            <Field label="Area"><input className="input" value={form.area} onChange={(e) => set("area", e.target.value)} /></Field>
            <Field label="Landmark"><input className="input" value={form.landmark} onChange={(e) => set("landmark", e.target.value)} /></Field>
            <Field label="City"><input className="input" value={form.city} onChange={(e) => set("city", e.target.value)} /></Field>
            <Field label="State">
              <SearchableSelect value={form.state} options={INDIAN_STATES} onChange={(v) => set("state", v)} placeholder="Select state" />
            </Field>
            <Field label="Country" small><input className="input" value={form.country} onChange={(e) => set("country", e.target.value)} /></Field>
            <Field label="PIN Code" small><input className="input" value={form.pincode} onChange={(e) => set("pincode", e.target.value)} /></Field>
            <Field label="Google Maps Link"><input className="input" placeholder="https://maps.google.com/…" value={form.mapsLink} onChange={(e) => set("mapsLink", e.target.value)} /></Field>
          </div>
        </Section>

        <Section title="Business Registration">
          <div className="pim-flow-grid">
            <Field label="GSTIN"><input className="input" value={form.gstin} onChange={(e) => set("gstin", e.target.value)} /></Field>
            <Field label="FSSAI Number"><input className="input" value={form.fssai} onChange={(e) => set("fssai", e.target.value)} /></Field>
            <Field label="PAN"><input className="input" value={form.pan} onChange={(e) => set("pan", e.target.value)} /></Field>
            <Field label="MSME Number (Optional)"><input className="input" value={form.msme} onChange={(e) => set("msme", e.target.value)} /></Field>
          </div>
        </Section>

        <Section title="Payment Details">
          <div className="pim-flow-grid">
            <Field label="UPI ID"><input className="input" value={form.upiId} onChange={(e) => set("upiId", e.target.value)} /></Field>
            <Field label="Bank Name"><input className="input" value={form.bankName} onChange={(e) => set("bankName", e.target.value)} /></Field>
            <Field label="Account Number"><input className="input" value={form.accountNumber} onChange={(e) => set("accountNumber", e.target.value)} /></Field>
            <Field label="IFSC Code" small><input className="input" value={form.ifsc} onChange={(e) => set("ifsc", e.target.value)} /></Field>
            <Field label="QR Code Image">
              {form.qrImage && <img src={form.qrImage} alt="QR" className="shop-img-preview" />}
              <input type="file" accept="image/*" onChange={(e) => onPickImage(e, "qrImage", 400)} />
            </Field>
          </div>
        </Section>

        <Section title="Business Hours">
          <div className="shop-hours-list">
            {WEEK_DAYS.map(([key, label]) => (
              <div className="shop-hours-row" key={key}>
                <span className="shop-hours-day">{label}</span>
                <label className="switch-row shop-hours-closed">
                  <input
                    type="checkbox"
                    checked={form.hours[key]?.closed || false}
                    onChange={(e) => setDay(key, { closed: e.target.checked })}
                  />
                  <span>Closed</span>
                </label>
                {!form.hours[key]?.closed && (
                  <>
                    <input type="time" className="input" value={form.hours[key]?.open || ""} onChange={(e) => setDay(key, { open: e.target.value })} />
                    <span className="muted">to</span>
                    <input type="time" className="input" value={form.hours[key]?.close || ""} onChange={(e) => setDay(key, { close: e.target.value })} />
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="pim-flow-grid" style={{ marginTop: 12 }}>
            <Field label="Closed on Sundays">
              <label className="switch-row">
                <input
                  type="checkbox"
                  checked={form.hours.sun?.closed || false}
                  onChange={(e) => setDay("sun", { closed: e.target.checked })}
                />
                <span>Yes</span>
              </label>
            </Field>
            <Field label="Holiday Notes"><input className="input" placeholder="e.g. Closed on public holidays" value={form.holidayNotes} onChange={(e) => set("holidayNotes", e.target.value)} /></Field>
          </div>
        </Section>

        <Section title="Social Media (optional)">
          <div className="pim-flow-grid">
            <Field label="Facebook"><input className="input" value={form.facebook} onChange={(e) => set("facebook", e.target.value)} /></Field>
            <Field label="Instagram"><input className="input" value={form.instagram} onChange={(e) => set("instagram", e.target.value)} /></Field>
            <Field label="YouTube"><input className="input" value={form.youtube} onChange={(e) => set("youtube", e.target.value)} /></Field>
            <Field label="X (Twitter)"><input className="input" value={form.twitter} onChange={(e) => set("twitter", e.target.value)} /></Field>
            <Field label="LinkedIn"><input className="input" value={form.linkedin} onChange={(e) => set("linkedin", e.target.value)} /></Field>
          </div>
        </Section>

        <Section title="Shop Logo & Banner">
          <p className="muted" style={{ marginTop: -4, marginBottom: 10 }}>
            Used on bills, receipts, the digital menu, customer QR menu, and website.
          </p>
          <div className="pim-flow-grid">
            <Field label="Shop Logo">
              {form.logo && <img src={form.logo} alt="Logo" className="shop-img-preview" />}
              <input type="file" accept="image/*" onChange={(e) => onPickImage(e, "logo", 400)} />
            </Field>
            <Field label="Banner Image">
              {form.banner && <img src={form.banner} alt="Banner" className="shop-img-preview shop-img-preview-wide" />}
              <input type="file" accept="image/*" onChange={(e) => onPickImage(e, "banner", 900)} />
            </Field>
          </div>
        </Section>

        <Section title="Tax Settings">
          <div className="pim-flow-grid">
            <Field label="GST Enabled">
              <label className="switch-row">
                <input type="checkbox" checked={form.gstEnabled} onChange={(e) => set("gstEnabled", e.target.checked)} />
                <span>Yes</span>
              </label>
            </Field>
            <Field label="GST Percentage" small>
              <input
                className="input" type="number" min="0" max="100" step="0.1"
                value={form.gstPercent} onChange={(e) => set("gstPercent", e.target.value)}
                {...numberGuards()}
              />
            </Field>
            <Field label="Invoice Prefix" small><input className="input" value={form.invoicePrefix} onChange={(e) => set("invoicePrefix", e.target.value)} /></Field>
          </div>
        </Section>

        {error && <p className="error">⚠️ {error}</p>}

        <div className="confirm-modal-actions" style={{ marginTop: 18 }}>
          <button type="button" className="btn-small" onClick={onClose}>Cancel</button>
          <button type="button" className="btn" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save Shop Details"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- top-level panel ----------

export default function MyShopPanel({ shopId, shops = [] }) {
  const [editing, setEditing] = useState(false);
  const shop = shops.find((s) => s.id === shopId) || null;

  if (!shop) {
    return (
      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>🏪 My Shop</p>
        <p className="muted">No shop set up yet. Add one from the Settings tab, or create it here.</p>
        <button type="button" className="btn" style={{ marginTop: 10 }} onClick={() => setEditing(true)}>
          + Add Shop Details
        </button>
        {editing && <ShopDetailsModal shop={null} shopId={null} onClose={() => setEditing(false)} />}
      </div>
    );
  }

  return (
    <div>
      <QuickInfoCard shop={shop} onEdit={() => setEditing(true)} />
      <DetailsCard shop={shop} onEdit={() => setEditing(true)} />
      <div className="card" style={{ marginTop: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Quick Contact</p>
        <ContactButtons shop={shop} />
      </div>
      {editing && <ShopDetailsModal shop={shop} shopId={shop.id} onClose={() => setEditing(false)} />}
    </div>
  );
}
