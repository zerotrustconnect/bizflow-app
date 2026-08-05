"use client";

// The 5-field summary table (Business Name/Type/Owner/Mobile/Operating
// Hours) plus a Call button — the "quick facts" view of the shop, separate
// from the full profile form (ShopDetailsModal handles editing everything).
import { useState } from "react";
import { useShopStatus } from "@/lib/useShopStatus";
import { callShop } from "@/lib/callShop";
import { waNumber } from "@/lib/phone";

function Row({ label, value }) {
  return (
    <div className="shop-detail-row">
      <span className="shop-detail-label">{label}</span>
      <span className="shop-detail-value">{value || "—"}</span>
    </div>
  );
}

export default function ShopDetailsTable({ shop }) {
  const status = useShopStatus(shop?.hours);
  const [feedback, setFeedback] = useState("");

  async function handleCall() {
    if (!shop?.mobile) return;
    const result = await callShop(shop.mobile);
    if (result.message) {
      setFeedback(result.message);
      setTimeout(() => setFeedback(""), 2500);
    }
  }

  const waTarget = shop?.whatsapp || shop?.mobile;
  function handleWhatsApp() {
    const number = waNumber(waTarget);
    if (!number || typeof window === "undefined") return;
    window.open(`https://wa.me/${number}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="card">
      <p className="section-title" style={{ marginTop: 0 }}>📋 Shop Details</p>
      <Row label="Business Name" value={shop?.name} />
      <Row label="Business Type" value={shop?.businessType} />
      <Row label="Owner" value={shop?.ownerName} />
      <Row label="Mobile" value={shop?.mobile} />
      <Row label="Operating Hours" value={status.label} />

      <div className="shop-details-actions">
        <button type="button" className="btn-small" onClick={handleCall} disabled={!shop?.mobile}>
          📞 Call
        </button>
        <button type="button" className="btn-small btn-whatsapp" onClick={handleWhatsApp} disabled={!waTarget}>
          💬 WhatsApp
        </button>
        {feedback && <span className="shop-details-feedback">{feedback}</span>}
      </div>
    </div>
  );
}
