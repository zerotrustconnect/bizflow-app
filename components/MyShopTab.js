"use client";

// Container for Settings > My Shop — composes the hero card, the details
// table, and the quick-actions grid, and owns the three modals they open
// (Edit Shop Details, Change Logo file picker, Change Hours).
import { useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { fileToResizedDataUrl } from "@/lib/image";
import { callShop } from "@/lib/callShop";
import ShopCard from "@/components/ShopCard";
import ShopDetailsTable from "@/components/ShopDetailsTable";
import QuickActionsGrid from "@/components/QuickActionsGrid";
import ChangeHoursModal from "@/components/ChangeHoursModal";
import { ShopDetailsModal } from "@/components/MyShopPanel";

export default function MyShopTab({ shopId, shops = [] }) {
  const shop = shops.find((s) => s.id === shopId) || null;
  const [editing, setEditing] = useState(false);
  const [changingHours, setChangingHours] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [logoError, setLogoError] = useState("");

  function flash(message) {
    setFeedback(message);
    setTimeout(() => setFeedback(""), 2500);
  }

  async function onChangeLogo(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file || !shop) return;
    setLogoError("");
    try {
      const url = await fileToResizedDataUrl(file, 300, 0.8);
      await updateDoc(doc(db, "shops", shop.id), { logo: url });
      flash("Logo updated!");
    } catch (err) {
      setLogoError(err?.message || "Could not process logo.");
    }
  }

  async function onCall() {
    if (!shop?.mobile) return;
    const result = await callShop(shop.mobile);
    if (result.message) flash(result.message);
  }

  if (!shop) {
    return (
      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>🏪 My Shop</p>
        <p className="muted">No shop set up yet. Add one to get started.</p>
        <button type="button" className="btn" style={{ marginTop: 10 }} onClick={() => setEditing(true)}>
          + Add Shop Details
        </button>
        {editing && <ShopDetailsModal shop={null} shopId={null} onClose={() => setEditing(false)} />}
      </div>
    );
  }

  return (
    <div>
      {feedback && <p className="shop-tab-feedback">✓ {feedback}</p>}
      {logoError && <p className="error">⚠️ {logoError}</p>}

      <ShopCard shop={shop} onEdit={() => setEditing(true)} onChangeLogo={onChangeLogo} />

      <div className="my-shop-grid">
        <ShopDetailsTable shop={shop} />
        <QuickActionsGrid
          onEdit={() => setEditing(true)}
          onChangeLogo={onChangeLogo}
          onCall={onCall}
          onChangeHours={() => setChangingHours(true)}
          canCall={!!shop.mobile}
        />
      </div>

      {editing && <ShopDetailsModal shop={shop} shopId={shop.id} onClose={() => setEditing(false)} />}
      {changingHours && (
        <ChangeHoursModal
          shop={shop}
          shopId={shop.id}
          onClose={() => setChangingHours(false)}
          onSaved={() => flash("Shop hours updated!")}
        />
      )}
    </div>
  );
}
