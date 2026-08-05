// Bulk Select & Batch Actions — Feature 1. Firestore writeBatch instead of
// the spec's REST endpoints (this app has no backend server — every write
// already goes straight from the client to Firestore, same as the rest of
// the app), chunked well under the 500-writes-per-batch cap since each item
// touches two docs (the inventory doc + its stockHistory row).
import { collection, doc, writeBatch, serverTimestamp } from "firebase/firestore";
import { db, auth } from "@/lib/firebase";

const CHUNK = 200; // 200 items * 2 writes = 400 writes per batch, safely under 500

async function runChunked(items, writeFn) {
  const results = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    const slice = items.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const item of slice) {
      results.push(writeFn(batch, item));
    }
    await batch.commit();
  }
  return results;
}

function logEntry(batch, item, { action, quantityChange, oldValue, newValue, reason, notes }) {
  const ref = doc(collection(db, "stockHistory"));
  batch.set(ref, {
    itemId: item.id,
    itemName: item.name || "",
    shopId: item.shopId || null,
    action,
    quantityChange: Number(quantityChange) || 0,
    oldValue: Number(oldValue) || 0,
    newValue: Number(newValue) || 0,
    reason: reason || "",
    notes: notes || "",
    by: auth.currentUser?.email || "",
    createdAt: serverTimestamp(),
  });
}

// Decrease every selected item's stock by the same quantity (same unit is
// assumed — the caller/UI is responsible for warning about mixed units
// before calling this, per Feature 1's "Edge Cases" §Mixed Units).
export async function bulkLogUsage(items, quantity, reason) {
  const q = Number(quantity) || 0;
  const warnings = [];
  await runChunked(items, (batch, item) => {
    const oldValue = Number(item.stock) || 0;
    const newValue = oldValue - q;
    if (newValue < 0) warnings.push(`${item.name}: stock is now negative`);
    batch.update(doc(db, "inventory", item.id), { stock: newValue, updatedAt: serverTimestamp() });
    logEntry(batch, item, { action: "used", quantityChange: -q, oldValue, newValue, reason: reason || "Bulk log usage" });
  });
  return { updated: items.length, warnings };
}

// action: "set_to" | "increase_by" | "decrease_by" | "set_to_reorder" | "set_to_zero"
export async function bulkAdjust(items, action, value, reason) {
  const v = Number(value) || 0;
  const results = await runChunked(items, (batch, item) => {
    const oldValue = Number(item.stock) || 0;
    let newValue;
    switch (action) {
      case "increase_by": newValue = oldValue + v; break;
      case "decrease_by": newValue = oldValue - v; break;
      case "set_to_reorder": newValue = Number(item.lowThreshold) || 0; break;
      case "set_to_zero": newValue = 0; break;
      default: newValue = v; // "set_to"
    }
    const oldStatusHealthy = oldValue > (Number(item.lowThreshold) || 0);
    const newStatusHealthy = newValue > (Number(item.lowThreshold) || 0);
    batch.update(doc(db, "inventory", item.id), { stock: newValue, updatedAt: serverTimestamp() });
    logEntry(batch, item, {
      action: "adjusted",
      quantityChange: newValue - oldValue,
      oldValue,
      newValue,
      reason: reason || "Bulk stock adjustment",
    });
    return { itemId: item.id, oldValue, newValue, statusChanged: oldStatusHealthy !== newStatusHealthy };
  });
  return { updated: items.length, results };
}

// Stock Reconciliation — Feature 8. `pairs` is [{ item, newValue }] — one
// entry per item the person actually entered a physical count for (items
// left blank during the count are skipped, not zeroed out).
export async function reconcileStock(pairs, reason) {
  const results = await runChunked(pairs, (batch, { item, newValue }) => {
    const oldValue = Number(item.stock) || 0;
    batch.update(doc(db, "inventory", item.id), { stock: newValue, updatedAt: serverTimestamp() });
    logEntry(batch, item, {
      action: "adjusted",
      quantityChange: newValue - oldValue,
      oldValue,
      newValue,
      reason: reason || "Stock reconciliation",
    });
    return { itemId: item.id, oldValue, newValue };
  });
  return { updated: pairs.length, results };
}

export async function bulkDelete(items) {
  await runChunked(items, (batch, item) => {
    logEntry(batch, item, {
      action: "adjusted",
      quantityChange: -(Number(item.stock) || 0),
      oldValue: Number(item.stock) || 0,
      newValue: 0,
      reason: "Item deleted (bulk)",
      notes: item.name,
    });
    batch.delete(doc(db, "inventory", item.id));
  });
  return { deleted: items.length };
}
