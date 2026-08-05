"use client";

// Hero section of the My Shop tab — logo, name, owner/phone, live
// open/closed status, and the two most common actions.
import { useShopStatus } from "@/lib/useShopStatus";

export default function ShopCard({ shop, onEdit, onChangeLogo }) {
  const status = useShopStatus(shop?.hours);

  return (
    <div className="card shop-card">
      <div className="shop-card-header">
        {shop?.logo ? (
          <img className="shop-card-logo" src={shop.logo} alt={shop.name ? `${shop.name} logo` : "Shop logo"} />
        ) : (
          <span className="shop-card-logo shop-card-logo-ph" role="img" aria-label="No logo set">🏪</span>
        )}
        <div className="shop-card-title">{shop?.name || "Unnamed shop"}</div>
      </div>

      <div className="shop-card-contact">
        {shop?.ownerName && (
          <div className="shop-card-contact-item">
            <span aria-hidden="true">👤</span>
            <span className="shop-card-contact-label">Owner:</span>
            <span className="shop-card-contact-value">{shop.ownerName}</span>
          </div>
        )}
        {shop?.mobile && (
          <div className="shop-card-contact-item">
            <span aria-hidden="true">📱</span>
            <span className="shop-card-contact-value">{shop.mobile}</span>
          </div>
        )}
      </div>

      <div className="shop-card-status" role="status">
        <span className={"shop-card-status-dot" + (status.open ? " open" : " closed")} aria-hidden="true">
          {status.indicator}
        </span>
        <span className="shop-card-status-text" style={{ color: status.color }}>
          {status.open ? "Open Now" : "Closed"}
        </span>
        <span className="shop-card-status-hours">{status.label.replace(/^(Open Now|Closed) ?/, "")}</span>
      </div>

      <div className="shop-card-actions">
        <button type="button" className="btn" onClick={onEdit}>✏️ Edit Shop Details</button>
        <label className="btn-small shop-card-logo-btn">
          🖼️ Change Logo
          <input type="file" accept="image/png,image/jpeg" hidden onChange={onChangeLogo} />
        </label>
      </div>
    </div>
  );
}
