"use client";

// Quick "Change Hours" action — edits just the weekly hours field, without
// opening the full Shop Details form. Same day-by-day editor as
// ShopDetailsModal's "Business Hours" section, saved on its own.
import { useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { WEEK_DAYS, defaultShopHours } from "@/lib/constants";

export default function ChangeHoursModal({ shop, shopId, onClose, onSaved }) {
  const [hours, setHours] = useState(shop?.hours || defaultShopHours());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function setDay(key, patch) {
    setHours((h) => ({ ...h, [key]: { ...h[key], ...patch } }));
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      await updateDoc(doc(db, "shops", shopId), { hours });
      onSaved && onSaved();
      onClose();
    } catch (e) {
      setError(e?.message || "Couldn't save — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kiosk-overlay" onClick={onClose}>
      <div className="confirm-modal" style={{ maxWidth: "min(560px, 94vw)", textAlign: "left" }} onClick={(e) => e.stopPropagation()}>
        <p className="confirm-modal-title">⏰ Change Hours</p>
        <div className="shop-hours-list">
          {WEEK_DAYS.map(([key, label]) => (
            <div className="shop-hours-row" key={key}>
              <span className="shop-hours-day">{label}</span>
              <label className="switch-row shop-hours-closed">
                <input
                  type="checkbox"
                  checked={hours[key]?.closed || false}
                  onChange={(e) => setDay(key, { closed: e.target.checked })}
                />
                <span>Closed</span>
              </label>
              {!hours[key]?.closed && (
                <>
                  <input type="time" className="input" value={hours[key]?.open || ""} onChange={(e) => setDay(key, { open: e.target.value })} />
                  <span className="muted">to</span>
                  <input type="time" className="input" value={hours[key]?.close || ""} onChange={(e) => setDay(key, { close: e.target.value })} />
                </>
              )}
            </div>
          ))}
        </div>

        {error && <p className="error">⚠️ {error}</p>}

        <div className="confirm-modal-actions" style={{ marginTop: 16 }}>
          <button type="button" className="btn-small" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save Hours"}</button>
        </div>
      </div>
    </div>
  );
}
