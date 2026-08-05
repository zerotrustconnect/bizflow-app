// Import CSV/Excel — Feature 10. Mirrors lib/menuBulkImport.js's
// template/parse pattern; writes follow components/BackupPanel.js's chunked
// writeBatch approach so large files never risk hitting Firestore's
// 500-writes-per-batch cap.
import * as XLSX from "xlsx";
import { collection, doc, writeBatch, serverTimestamp } from "firebase/firestore";
import { db, auth } from "@/lib/firebase";

const SHEET_NAME = "Inventory";
const WRITE_CHUNK = 200; // 200 items * up to 2 writes = 400, safely under 500

export const IMPORT_COLUMNS = [
  { header: "Item Name", key: "name" },
  { header: "Category", key: "category" },
  { header: "Unit", key: "unit" },
  { header: "Current Stock", key: "stock" },
  { header: "Reorder Point", key: "reorderPoint" },
  { header: "Supplier", key: "supplier" },
  { header: "Notes", key: "notes" },
];

export function buildImportTemplateWorkbook() {
  const example = {
    "Item Name": "Apple",
    Category: "Fruit",
    Unit: "kg",
    "Current Stock": 10,
    "Reorder Point": 4,
    Supplier: "",
    Notes: "",
  };
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([example], { header: IMPORT_COLUMNS.map((c) => c.header) });
  XLSX.utils.book_append_sheet(wb, ws, SHEET_NAME);
  return wb;
}

export function downloadImportTemplate() {
  XLSX.writeFile(buildImportTemplateWorkbook(), "bizflow-inventory-import-template.xlsx");
}

// Doesn't touch Firestore — just parses + validates. `existingItems` (from
// the current shop) is used to flag rows as new vs. an update to an
// existing item, matched by name (case-insensitive).
export function parseInventoryFile(arrayBuffer, existingItems) {
  const wb = XLSX.read(arrayBuffer, { type: "array" });
  const ws = wb.Sheets[SHEET_NAME] || wb.Sheets[wb.SheetNames[0]];
  if (!ws) return [];
  const rawRows = XLSX.utils.sheet_to_json(ws, { defval: "" });
  const byName = new Map(existingItems.map((i) => [i.name.trim().toLowerCase(), i]));

  return rawRows
    .filter((raw) => Object.values(raw).some((v) => String(v ?? "").trim() !== ""))
    .map((raw, idx) => {
      const name = String(raw["Item Name"] ?? raw["Name"] ?? "").trim();
      const category = String(raw["Category"] ?? "").trim();
      const unit = String(raw["Unit"] ?? "").trim();
      const stockRaw = String(raw["Current Stock"] ?? "").trim();
      const stock = stockRaw === "" ? 0 : Number(stockRaw);
      const rpRaw = String(raw["Reorder Point"] ?? "").trim();
      const reorderPoint = rpRaw === "" ? null : Number(rpRaw);
      const supplier = String(raw["Supplier"] ?? "").trim();
      const notes = String(raw["Notes"] ?? "").trim();

      const errors = [];
      if (!name) errors.push("Item name is required");
      if (!unit) errors.push("Unit is required");
      if (isNaN(stock) || stock < 0) errors.push("Current stock must be a number ≥ 0");
      if (reorderPoint !== null && (isNaN(reorderPoint) || reorderPoint < 0)) errors.push("Reorder point must be a number ≥ 0");

      const existing = name ? byName.get(name.toLowerCase()) : null;

      return {
        rowNumber: idx + 2,
        name, category, unit, stock, reorderPoint, supplier, notes,
        errors,
        isNew: !existing,
        existingId: existing?.id || null,
        existingStock: existing?.stock ?? null,
      };
    });
}

// Writes valid rows: creates new inventory docs, updates existing ones
// (stock included — an import is treated the same as a physical
// recount/restock), and logs a stockHistory entry per changed item.
export async function applyInventoryImport(rows, shopId) {
  const valid = rows.filter((r) => r.errors.length === 0);
  let created = 0, updated = 0;
  for (let i = 0; i < valid.length; i += WRITE_CHUNK) {
    const slice = valid.slice(i, i + WRITE_CHUNK);
    const batch = writeBatch(db);
    for (const r of slice) {
      if (r.isNew) {
        const ref = doc(collection(db, "inventory"));
        batch.set(ref, {
          name: r.name,
          category: r.category,
          unit: r.unit,
          stock: r.stock,
          lowThreshold: r.reorderPoint,
          supplier: r.supplier,
          notes: r.notes,
          favorite: false,
          shopId: shopId || null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        created++;
        if (r.stock > 0) {
          batch.set(doc(collection(db, "stockHistory")), {
            itemId: ref.id, itemName: r.name, shopId: shopId || null,
            action: "purchased", quantityChange: r.stock, oldValue: 0, newValue: r.stock,
            reason: "Imported", notes: "", by: auth.currentUser?.email || "", createdAt: serverTimestamp(),
          });
        }
      } else {
        const ref = doc(db, "inventory", r.existingId);
        batch.update(ref, {
          category: r.category,
          unit: r.unit,
          stock: r.stock,
          lowThreshold: r.reorderPoint,
          supplier: r.supplier,
          notes: r.notes,
          updatedAt: serverTimestamp(),
        });
        updated++;
        const oldValue = Number(r.existingStock) || 0;
        if (oldValue !== r.stock) {
          batch.set(doc(collection(db, "stockHistory")), {
            itemId: r.existingId, itemName: r.name, shopId: shopId || null,
            action: "adjusted", quantityChange: r.stock - oldValue, oldValue, newValue: r.stock,
            reason: "Imported", notes: "", by: auth.currentUser?.email || "", createdAt: serverTimestamp(),
          });
        }
      }
    }
    await batch.commit();
  }
  return { created, updated };
}
