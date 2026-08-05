"use client";

// Stock Reconciliation — Feature 8. Steps: Count → Review mismatches → Done.
// Only items the person actually types a count for get adjusted; anything
// left blank is treated as "not counted this time" and is skipped.
import { useMemo, useState } from "react";
import { numberGuards } from "@/lib/validation";
import { reconcileStock } from "@/lib/inventoryBulk";

export default function ReconcileModal({ items, onClose, onDone }) {
  const [step, setStep] = useState("count"); // "count" | "review" | "done"
  const [counts, setCounts] = useState({}); // itemId -> raw string
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState(null);

  const sorted = useMemo(() => [...items].sort((a, b) => a.name.localeCompare(b.name)), [items]);

  const pairs = useMemo(() => {
    return sorted
      .filter((i) => counts[i.id] !== undefined && counts[i.id] !== "")
      .map((i) => ({ item: i, newValue: Number(counts[i.id]), oldValue: Number(i.stock) || 0 }))
      .filter((p) => !isNaN(p.newValue) && p.newValue !== p.oldValue);
  }, [sorted, counts]);

  const countedTotal = sorted.filter((i) => counts[i.id] !== undefined && counts[i.id] !== "").length;

  async function confirmReconcile() {
    setBusy(true);
    setErr("");
    try {
      const res = await reconcileStock(pairs.map(({ item, newValue }) => ({ item, newValue })), "Stock reconciliation");
      setResult(res);
      setStep("done");
      onDone && onDone();
    } catch (e) {
      setErr(e?.message || "Something went wrong — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kiosk-overlay" onClick={busy ? undefined : onClose}>
      <div className="kiosk-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        {step === "count" && (
          <>
            <p className="section-title" style={{ marginTop: 0 }}>Stock count</p>
            <p className="muted" style={{ marginTop: 0, marginBottom: 12 }}>
              Enter the physical count for each item you're checking. Leave the rest blank — they won't be touched.
            </p>
            <div className="reconcile-list">
              {sorted.map((i) => (
                <div className="reconcile-row" key={i.id}>
                  <span className="reconcile-name">{i.name}</span>
                  <span className="muted reconcile-current">System: {i.stock} {i.unit || ""}</span>
                  <input
                    className="input reconcile-input"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="Count"
                    value={counts[i.id] ?? ""}
                    onChange={(e) => setCounts((c) => ({ ...c, [i.id]: e.target.value }))}
                    {...numberGuards()}
                  />
                </div>
              ))}
              {sorted.length === 0 && <p className="muted">No items to count.</p>}
            </div>
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={onClose}>Cancel</button>
              <button className="btn" disabled={countedTotal === 0} onClick={() => setStep("review")}>
                Review ({countedTotal} counted) →
              </button>
            </div>
          </>
        )}

        {step === "review" && (
          <>
            <p className="section-title" style={{ marginTop: 0 }}>Review mismatches</p>
            {pairs.length === 0 ? (
              <p className="muted">All counted items already match the system — nothing to adjust.</p>
            ) : (
              <div className="reconcile-list">
                {pairs.map(({ item, oldValue, newValue }) => (
                  <div className="reconcile-row reconcile-diff" key={item.id}>
                    <span className="reconcile-name">{item.name}</span>
                    <span className="muted">{oldValue} {item.unit || ""} → <strong>{newValue} {item.unit || ""}</strong></span>
                    <span className={newValue > oldValue ? "vendor-stat-value" : "vendor-stat-value red"}>
                      {newValue > oldValue ? "+" : ""}{Math.round((newValue - oldValue) * 100) / 100}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {err && <p className="error">⚠️ {err}</p>}
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={() => setStep("count")} disabled={busy}>← Back</button>
              <button className="btn" onClick={confirmReconcile} disabled={busy || pairs.length === 0}>
                {busy ? "Saving…" : `Adjust ${pairs.length} item${pairs.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </>
        )}

        {step === "done" && (
          <div className="fix-stock-success">
            <div className="fix-stock-success-icon">✓</div>
            <p><strong>Reconciliation complete</strong></p>
            <p className="muted">{result?.updated || 0} item{result?.updated === 1 ? "" : "s"} adjusted to match the physical count.</p>
            <div className="confirm-modal-actions">
              <button className="btn" onClick={onClose}>Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
