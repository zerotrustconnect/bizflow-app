// Backup / restore column definitions, shared by the Export and Import flows
// in components/BackupPanel.js.
//
// Design notes:
// - Every row carries the original Firestore document ID (column "_id").
//   Import writes back with that *same* ID (setDoc, not addDoc), so
//   re-importing the same file twice is a no-op the second time — nothing
//   is ever duplicated. Rows whose ID is blank/unrecognised are treated as
//   brand-new records.
// - Large base64 fields (menu item photos, shop logos) are deliberately
//   left out of the spreadsheet — some images alone can exceed Excel's
//   ~32K-character single-cell limit. A "hasImage"/"hasLogo" column tells
//   you which records had one, so you know what to re-upload after a
//   restore; everything else (name, price, category, sales, etc.) is
//   preserved exactly.
import { Timestamp } from "firebase/firestore";

function exportValue(type, raw) {
  if (raw === undefined || raw === null) return "";
  switch (type) {
    case "timestamp":
      return typeof raw.toDate === "function" ? raw.toDate().toISOString() : "";
    case "json":
      return JSON.stringify(raw);
    case "boolean":
      return raw === true;
    case "number":
      return typeof raw === "number" ? raw : Number(raw) || 0;
    default:
      return raw;
  }
}

function importValue(type, raw, def) {
  const empty = raw === "" || raw === undefined || raw === null;
  if (empty) return def !== undefined ? def : null;
  switch (type) {
    case "timestamp": {
      const d = new Date(raw);
      return isNaN(d.getTime()) ? (def !== undefined ? def : null) : Timestamp.fromDate(d);
    }
    case "json":
      try {
        return JSON.parse(raw);
      } catch {
        return def !== undefined ? def : null;
      }
    case "boolean":
      return raw === true || raw === "TRUE" || raw === "true" || raw === 1 || raw === "1";
    case "number":
      return Number(raw) || 0;
    default:
      return String(raw);
  }
}

// A document -> one spreadsheet row.
export function docToRow(config, id, data) {
  const row = {};
  for (const col of config.columns) {
    if (col.type === "id") { row[col.header] = id; continue; }
    if (col.type === "info") { row[col.header] = col.compute ? col.compute(data) : ""; continue; }
    row[col.header] = exportValue(col.type, data[col.field]);
  }
  return row;
}

// A spreadsheet row -> { id, data } ready to setDoc().
export function rowToDoc(config, row) {
  let id = "";
  const data = {};
  for (const col of config.columns) {
    if (col.type === "id") { id = row[col.header] != null ? String(row[col.header]).trim() : ""; continue; }
    if (col.type === "info") continue; // export-only, never written back
    data[col.field] = importValue(col.type, row[col.header], col.default);
  }
  return { id, data };
}

export const BACKUP_COLLECTIONS = [
  {
    key: "sales",
    label: "Sales",
    collectionPath: "sales",
    columns: [
      { header: "_id", type: "id" },
      { header: "createdAt", field: "createdAt", type: "timestamp" },
      { header: "items", field: "items", type: "json", default: [] },
      { header: "subtotal", field: "subtotal", type: "number", default: 0 },
      { header: "tax", field: "tax", type: "number", default: 0 },
      { header: "total", field: "total", type: "number", default: 0 },
      { header: "paymentMethod", field: "paymentMethod", type: "string", default: "Cash" },
      { header: "shopId", field: "shopId", type: "string", default: null },
      { header: "backdated", field: "backdated", type: "boolean", default: false },
      { header: "edited", field: "edited", type: "boolean", default: false },
      { header: "fromOrder", field: "fromOrder", type: "string", default: "" },
    ],
  },
  {
    key: "expenses",
    label: "Purchases & Expenses",
    collectionPath: "expenses",
    columns: [
      { header: "_id", type: "id" },
      { header: "type", field: "type", type: "string", default: "other" }, // "purchase" | "other"
      { header: "description", field: "description", type: "string", default: "" },
      { header: "category", field: "category", type: "string", default: "Other" },
      { header: "qty", field: "qty", type: "number", default: null },
      { header: "unit", field: "unit", type: "string", default: null },
      { header: "amount", field: "amount", type: "number", default: 0 },
      { header: "ratePerUnit", field: "ratePerUnit", type: "number", default: null },
      { header: "expiry", field: "expiry", type: "timestamp", default: null },
      { header: "date", field: "date", type: "timestamp", default: null },
      { header: "shopId", field: "shopId", type: "string", default: null },
      { header: "backdated", field: "backdated", type: "boolean", default: false },
      { header: "edited", field: "edited", type: "boolean", default: false },
      { header: "createdAt", field: "createdAt", type: "timestamp", default: null },
    ],
  },
  {
    key: "inventory",
    label: "Inventory",
    collectionPath: "inventory",
    columns: [
      { header: "_id", type: "id" },
      { header: "name", field: "name", type: "string", default: "" },
      { header: "nameLower", field: "nameLower", type: "string", default: "" },
      { header: "unit", field: "unit", type: "string", default: "" },
      { header: "category", field: "category", type: "string", default: "Other" },
      { header: "stock", field: "stock", type: "number", default: 0 },
      { header: "lowThreshold", field: "lowThreshold", type: "number", default: 2 },
      { header: "nextExpiry", field: "nextExpiry", type: "timestamp", default: null },
      { header: "shopId", field: "shopId", type: "string", default: null },
      { header: "createdAt", field: "createdAt", type: "timestamp", default: null },
      { header: "updatedAt", field: "updatedAt", type: "timestamp", default: null },
    ],
  },
  {
    key: "menuItems",
    label: "Menu Items",
    collectionPath: "menuItems",
    columns: [
      { header: "_id", type: "id" },
      { header: "name", field: "name", type: "string", default: "" },
      { header: "description", field: "description", type: "string", default: "" },
      { header: "price", field: "price", type: "number", default: 0 },
      { header: "category", field: "category", type: "string", default: "Menu" },
      { header: "variant", field: "variant", type: "string", default: "" },
      { header: "taxEnabled", field: "taxEnabled", type: "boolean", default: false },
      { header: "taxRate", field: "taxRate", type: "number", default: 0 },
      { header: "hasImage", type: "info", compute: (d) => (d.image ? "yes" : "no") },
      { header: "available", field: "available", type: "boolean", default: true },
      { header: "shopId", field: "shopId", type: "string", default: null },
      { header: "createdAt", field: "createdAt", type: "timestamp", default: null },
    ],
  },
  {
    key: "shops",
    label: "Shops",
    collectionPath: "shops",
    columns: [
      { header: "_id", type: "id" },
      { header: "name", field: "name", type: "string", default: "" },
      { header: "hasLogo", type: "info", compute: (d) => (d.logo ? "yes" : "no") },
      { header: "createdAt", field: "createdAt", type: "timestamp", default: null },
    ],
  },
];

// Settings lives as a single document (settings/app), not a collection —
// handled separately from BACKUP_COLLECTIONS since there's no per-row
// duplicate concept, just one row that always merges into that doc.
export const SETTINGS_BACKUP = {
  key: "settings",
  label: "Settings",
  columns: [
    { header: "ownerEmails", field: "ownerEmails", type: "json", default: [] },
    { header: "upiId", field: "upiId", type: "string", default: "" },
    { header: "upiName", field: "upiName", type: "string", default: "" },
    { header: "shopkeeperSeesTotals", field: "shopkeeperSeesTotals", type: "boolean", default: false },
    { header: "showQuantityOnMenu", field: "showQuantityOnMenu", type: "boolean", default: true },
    { header: "menuCategories", field: "menuCategories", type: "json", default: [] },
    { header: "purchaseCategories", field: "purchaseCategories", type: "json", default: [] },
    { header: "expenseCategories", field: "expenseCategories", type: "json", default: [] },
  ],
};
