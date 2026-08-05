"use client";

// Feature 1 workflows 1 & 2 (Bulk Log Usage / Bulk Adjust Stock) — shared
// shell since both are "pick a quantity/action, preview the effect on every
// selected item, confirm" flows that only differ in what they compute.
import { useMemo, useState } from "react";
import { numberGuards } from "@/lib/validation";
import { bulkLogUsage, bulkAdjust } from "@/lib/inventoryBulk";

const USAGE_REASONS = ["Daily usage", "Waste", "Damaged", "Other"];
const ADJUST_REASONS = ["Inventory mismatch", "Damage/spoilage", "Theft/loss", "System error", "Other"];
const ADJUST_ACTIONS = [
  { value: "set_to", label: "Set all to…" },
  { value: "increase_by", label: "Increase by…" },
  { value: "decrease_by", label: "Decrease by…" },
  { value: "set_to_reorder", label: "Set to reorder point" },
  { value: "set_to_zero", label: "Set to 0 (clear all)" },
];

export default function BulkActionModal({ kind, items, onClose, onDone }) {
  const isUsage = kind === "usage";
  const [quantity, setQuantity] = useState("");
  const [action, setAction] = useState("set_to");
  const [reason, setReason] = useState(isUsage ? USAGE_REASONS[0] : ADJUST_REASONS[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const mixedUnits = useMemo(() => new Set(items.map((i) => i.unit || "")).size > 1, [items]);
  const needsValue = isUsage || (action !== "set_to_reorder" && action !== "set_to_zero");
  const value = Number(quantity) || 0;

  const preview = useMemo(() => {
    return items.map((i) => {
      const old = Number(i.stock) || 0;
      let next;
      if (isUsage) next = old - value;
      else if (action === "increase_by") next = old + value;
      else if (action === "decrease_by") next = old - value;
      else if (action === "set_to_reorder") next = Number(i.lowThreshold) || 0;
      else if (action === "set_to_zero") next = 0;
      else next = value;
      return { item: i, old, next };
    });
  }, [items, isUsage, action, value]);

  // Checked live as the quantity is typed, not just after saving — the
  // person should see this before they commit, not as a browser alert()
  // afterwards.
  const negativeWarnings = useMemo(
    () => (quantity === "" ? [] : preview.filter((p) => p.next < 0).map((p) => `${p.item.name}: stock is now negative`)),
    [preview, quantity]
  );

  async function confirm() {
    if (needsValue && (quantity === "" || isNaN(value))) { setErr("Enter a quantity."); return; }
    setBusy(true);
    setErr("");
    try {
      if (isUsage) await bulkLogUsage(items, value, reason);
      else await bulkAdjust(items, action, value, reason);
      onDone && onDone();
      onClose();
    } catch (e) {
      setErr(e?.message || "Something went wrong — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kiosk-overlay" onClick={onClose}>
      <div className="kiosk-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <p className="section-title" style={{ marginTop: 0 }}>
          {isUsage ? "Log usage" : "Adjust stock"} — {items.length} selected item{items.length === 1 ? "" : "s"}
        </p>

        {mixedUnits && (
          <p className="alert-banner alert-amber" style={{ marginBottom: 12 }}>
            ⚠️ Selected items have different units — the same number will be applied to each as entered.
          </p>
        )}

        {!isUsage && (
          <>
            <label className="label">Action</label>
            <select className="input" value={action} onChange={(e) => setAction(e.target.value)} style={{ marginBottom: 10 }}>
              {ADJUST_ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </>
        )}

        {needsValue && (
          <>
            <label className="label">{isUsage ? "Quantity used" : "Amount"}</label>
            <input
              className="input"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              style={{ marginBottom: 10 }}
              {...numberGuards()}
            />
          </>
        )}

        <label className="label">Reason{isUsage ? " (optional)" : ""}</label>
        <select className="input" value={reason} onChange={(e) => setReason(e.target.value)} style={{ marginBottom: 12 }}>
          {(isUsage ? USAGE_REASONS : ADJUST_REASONS).map((r) => <option key={r} value={r}>{r}</option>)}
        </select>

        <p className="label" style={{ marginBottom: 6 }}>Items affected</p>
        <div className="reconcile-list" style={{ marginBottom: 12 }}>
          {preview.map(({ item, old, next }) => (
            <div className="reconcile-row" key={item.id}>
              <span className="reconcile-name">{item.name}</span>
              <span className="muted">{old} {item.unit || ""} → <strong className={next < 0 ? "fix-stock-negative" : ""}>{next} {item.unit || ""}</strong></span>
            </div>
          ))}
        </div>

        {negativeWarnings.length > 0 && (
          <p className="alert-banner alert-amber" style={{ marginBottom: 12 }}>
            ⚠️ {negativeWarnings.join(" · ")}
          </p>
        )}

        {err && <p className="error">⚠️ {err}</p>}

        <div className="confirm-modal-actions">
          <button className="btn-small" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn" onClick={confirm} disabled={busy}>{busy ? "Saving…" : isUsage ? "Log usage" : "Confirm"}</button>
        </div>
      </div>
    </div>
  );
}
