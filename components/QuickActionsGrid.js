"use client";

// 4-button quick-actions grid — responsive (4 cols desktop, 2 cols mobile
// via CSS, see .quick-actions-grid).
export default function QuickActionsGrid({ onEdit, onChangeLogo, onCall, onChangeHours, canCall }) {
  return (
    <div className="card">
      <p className="section-title" style={{ marginTop: 0 }}>Quick Actions</p>
      <div className="quick-actions-grid">
        <button type="button" className="quick-action-btn primary" onClick={onEdit}>
          <span className="quick-action-icon" aria-hidden="true">✏️</span>
          <span>Edit Shop Details</span>
        </button>

        <label className="quick-action-btn">
          <span className="quick-action-icon" aria-hidden="true">🖼️</span>
          <span>Change Logo</span>
          <input type="file" accept="image/png,image/jpeg" hidden onChange={onChangeLogo} />
        </label>

        <button type="button" className="quick-action-btn" onClick={onCall} disabled={!canCall}>
          <span className="quick-action-icon" aria-hidden="true">📞</span>
          <span>Call Shop</span>
        </button>

        <button type="button" className="quick-action-btn" onClick={onChangeHours}>
          <span className="quick-action-icon" aria-hidden="true">⏰</span>
          <span>Change Hours</span>
        </button>
      </div>
    </div>
  );
}
