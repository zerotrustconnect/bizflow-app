import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db, auth } from "@/lib/firebase";

// Writes one audit-trail row to the `stockHistory` collection whenever an
// item's stock changes. Logging must never block the primary stock update,
// so failures here are swallowed (and reported to the console) rather than
// thrown.
//
// action: "used" | "purchased" | "set" | "adjusted"
export async function logStockHistory({
  itemId,
  itemName,
  shopId,
  action,
  quantityChange,
  oldValue,
  newValue,
  reason,
  notes,
}) {
  try {
    await addDoc(collection(db, "stockHistory"), {
      itemId,
      itemName: itemName || "",
      shopId: shopId || null,
      action,
      quantityChange: Number(quantityChange) || 0,
      oldValue: Number(oldValue) || 0,
      newValue: Number(newValue) || 0,
      reason: reason || "",
      notes: notes || "",
      by: auth.currentUser?.email || "",
      createdAt: serverTimestamp(),
    });
  } catch (e) {
    console.error("Failed to log stock history:", e);
  }
}
