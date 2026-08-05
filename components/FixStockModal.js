"use client";

import { useState, useEffect, useRef } from "react";
import { doc, updateDoc, serverTimestamp } from "firebase/firestore";
import { db, auth } from "@/lib/firebase";
import { logStockHistory } from "@/lib/inventoryHistory";
import { numberGuards } from "@/lib/validation";

const REASONS = [
  { value: "inventory_mismatch", label: "Inventory mismatch (counted wrong)" },
  { value: "damage_spoilage", label: "Damage/spoilage" },
  { value: "theft_loss", label: "Theft/loss" },
  { value: "system_error", label: "System error" },
  { value: "other", label: "Something else" },
];

// "Adjust Stock" wizard — Feature spec's Interaction 3: reason → fix option
// → confirm → success. Used both for the ordinary "Adjust Stock" action on
// any item and for correcting a negative balance (same workflow either way).
// `item` is the inventory doc ({ id, name, stock, unit, ... }).
export default function FixStockModal({ item, onClose }) {
  const unit = item.unit || "units";
  const FIX_OPTIONS = [
    { value: "set_to_zero", label: `Set to 0 ${unit}` },
    { value: "set_to_reorder", label: `Set to reorder point (${item.lowThreshold ?? 0} ${unit})` },
    { value: "manual_amount", label: "Enter custom amount" },
  ];

  const [step, setStep] = useState("reason");
  const [reason, setReason] = useState(null);
  const [fixOption, setFixOption] = useState(null);
  const [customAmount, setCustomAmount] = useState("0");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [undoLeft, setUndoLeft] = useState(0);
  const undoRef = useRef(null);

  useEffect(() => {
    if (undoLeft <= 0) return;
    const t = setTimeout(() => setUndoLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [undoLeft]);

  const newValue =
    fixOption === "manual_amount" ? Number(customAmount) || 0 :
    fixOption === "set_to_reorder" ? Number(item.lowThreshold) || 0 :
    0;

  async function confirmFix() {
    setBusy(true);
    setErr("");
    const oldValue = Number(item.stock) || 0;
    try {
      await updateDoc(doc(db, "inventory", item.id), {
        stock: newValue,
        updatedAt: serverTimestamp(),
        lastAdjustedAt: serverTimestamp(),
        lastAdjustedBy: auth.currentUser?.email || "",
        adjustmentReason: reason,
      });
      await logStockHistory({
        itemId: item.id,
        itemName: item.name,
        shopId: item.shopId,
        action: "adjusted",
        quantityChange: newValue - oldValue,
        oldValue,
        newValue,
        reason: REASONS.find((r) => r.value === reason)?.label || reason,
        notes: FIX_OPTIONS.find((o) => o.value === fixOption)?.label || "",
      });
      undoRef.current = oldValue;
      setUndoLeft(15);
      setStep("success");
    } catch (e) {
      setErr(e?.message || "Something went wrong — please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (undoRef.current == null) return;
    const revertTo = undoRef.current;
    const oldValue = newValue;
    undoRef.current = null;
    setUndoLeft(0);
    try {
      await updateDoc(doc(db, "inventory", item.id), {
        stock: revertTo,
        updatedAt: serverTimestamp(),
      });
      await logStockHistory({
        itemId: item.id,
        itemName: item.name,
        shopId: item.shopId,
        action: "adjusted",
        quantityChange: revertTo - oldValue,
        oldValue,
        newValue: revertTo,
        reason: "Undo previous adjustment",
        notes: "",
      });
      onClose();
    } catch (e) {
      setErr(e?.message || "Couldn't undo — please try again.");
    }
  }

  return (
    <div className="kiosk-overlay" onClick={onClose}>
      <div className="confirm-modal fix-stock-modal" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-modal-title">Adjust {item.name} stock</p>

        <div className="fix-stock-current">
          <span className="muted">Current stock</span>
          <strong className={Number(item.stock) < 0 ? "fix-stock-negative" : ""}>
            {item.stock} {unit}{Number(item.stock) < 0 ? " (negative)" : ""}
          </strong>
        </div>

        {step === "reason" && (
          <div className="fix-stock-step">
            <p className="label" style={{ marginBottom: 10 }}>What happened?</p>
            <div className="fix-stock-options">
              {REASONS.map((r) => (
                <label key={r.value} className="fix-stock-option">
                  <input
                    type="radio"
                    name="fs-reason"
                    checked={reason === r.value}
                    onChange={() => setReason(r.value)}
                  />
                  <span>{r.label}</span>
                </label>
              ))}
            </div>
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={onClose}>Cancel</button>
              <button className="btn" disabled={!reason} onClick={() => setStep("fix")}>Next →</button>
            </div>
          </div>
        )}

        {step === "fix" && (
          <div className="fix-stock-step">
            <p className="label" style={{ marginBottom: 10 }}>How should stock be fixed?</p>
            <div className="fix-stock-options">
              {FIX_OPTIONS.map((o) => (
                <label key={o.value} className="fix-stock-option">
                  <input
                    type="radio"
                    name="fs-fix"
                    checked={fixOption === o.value}
                    onChange={() => setFixOption(o.value)}
                  />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            {fixOption === "manual_amount" && (
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder={`New stock in ${unit}`}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                style={{ marginTop: 10 }}
                {...numberGuards()}
              />
            )}
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={() => setStep("reason")}>← Back</button>
              <button className="btn" disabled={!fixOption} onClick={() => setStep("confirm")}>Review →</button>
            </div>
          </div>
        )}

        {step === "confirm" && (
          <div className="fix-stock-step">
            <p className="label" style={{ marginBottom: 10 }}>Confirm adjustment</p>
            <div className="fix-stock-summary">
              <div><span>Item</span><strong>{item.name}</strong></div>
              <div><span>Current</span><strong>{item.stock} {unit}</strong></div>
              <div><span>New</span><strong className="fix-stock-new">{newValue} {unit}</strong></div>
              <div><span>Reason</span><strong>{REASONS.find((r) => r.value === reason)?.label}</strong></div>
            </div>
            <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>
              ⚠️ This updates inventory and is logged in the Transaction Log.
            </p>
            {err && <p className="error" style={{ marginTop: 8 }}>⚠️ {err}</p>}
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={() => setStep("fix")} disabled={busy}>← Back</button>
              <button className="btn btn-danger" onClick={confirmFix} disabled={busy}>
                {busy ? "Saving…" : "Yes, confirm"}
              </button>
            </div>
          </div>
        )}

        {step === "success" && (
          <div className="fix-stock-step fix-stock-success">
            <div className="fix-stock-success-icon">✓</div>
            <p><strong>Stock adjusted</strong></p>
            <p className="muted">{item.name}: {item.stock} → {newValue} {unit}</p>
            {err && <p className="error" style={{ marginTop: 8 }}>⚠️ {err}</p>}
            <div className="confirm-modal-actions">
              {undoLeft > 0 && (
                <button className="btn-small" onClick={undo}>Undo ({undoLeft}s)</button>
              )}
              <button className="btn" onClick={onClose}>Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
