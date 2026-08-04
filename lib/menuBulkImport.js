// Bulk-upload menu items from a spreadsheet — text/price/category data only.
// Photos are deliberately out of scope here (see MenuManager.js): items land
// with no photo and fall back to the auto-image lookup, then get a manual
// "Add photo" tap per item afterward, same as adding one item ever does.
import * as XLSX from "xlsx";

const SHEET_NAME = "Menu Items";

export const BULK_COLUMNS = [
  { header: "Name", key: "name" },
  { header: "Description", key: "description" },
  { header: "Category", key: "category" },
  { header: "Quantity", key: "variant" },
  { header: "Price", key: "price" },
  { header: "Tax Enabled (yes/no)", key: "taxEnabled" },
  { header: "Tax %", key: "taxRate" },
  { header: "Available (yes/no)", key: "available" },
];

function truthy(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  return s === "yes" || s === "y" || s === "true" || s === "1";
}
function falsy(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  return s === "no" || s === "n" || s === "false" || s === "0";
}

// Downloadable starter file — headers plus one example row so the format
// (especially the yes/no columns) is obvious at a glance.
export function buildTemplateWorkbook(categories = []) {
  const example = {
    Name: "Masala Chai",
    Description: "Fresh, made to order",
    Category: categories[0] || "Tea & Coffee",
    Quantity: "150 ml",
    Price: 15,
    "Tax Enabled (yes/no)": "no",
    "Tax %": "",
    "Available (yes/no)": "yes",
  };
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([example], { header: BULK_COLUMNS.map((c) => c.header) });
  XLSX.utils.book_append_sheet(wb, ws, SHEET_NAME);
  return wb;
}

// "Juice & Chaat Junction" -> "Juice-and-Chaat-Junction" — keeps the
// shop's own name in the downloaded filename instead of a generic one.
function slugifyShopName(name) {
  const slug = String(name || "")
    .trim()
    .replace(/&/g, " and ")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "bizflow";
}

export function downloadTemplate(categories, shopName) {
  const wb = buildTemplateWorkbook(categories);
  XLSX.writeFile(wb, `${slugifyShopName(shopName)}-menu-items-template.xlsx`);
}

// Parses an uploaded file's ArrayBuffer into normalized, validated rows.
// Doesn't touch Firestore — the caller decides new-vs-update and writes.
export async function parseMenuWorkbook(arrayBuffer) {
  const wb = XLSX.read(arrayBuffer, { type: "array" });
  const ws = wb.Sheets[SHEET_NAME] || wb.Sheets[wb.SheetNames[0]];
  if (!ws) return [];
  const rawRows = XLSX.utils.sheet_to_json(ws, { defval: "" });

  return rawRows
    // Drop fully-blank rows (trailing empty spreadsheet rows) before
    // validating anything — an empty row isn't a real item with errors.
    .filter((raw) => Object.values(raw).some((v) => String(v ?? "").trim() !== ""))
    .map((raw, idx) => {
      const name = String(raw["Name"] ?? "").trim();
      const description = String(raw["Description"] ?? "").trim();
      const category = String(raw["Category"] ?? "").trim();
      const variant = String(raw["Quantity"] ?? "").trim();
      const priceRaw = String(raw["Price"] ?? "").trim();
      const price = priceRaw === "" ? NaN : Number(priceRaw);
      const taxEnabled = truthy(raw["Tax Enabled (yes/no)"]);
      const taxRate = Number(raw["Tax %"]) || 0;
      const availableRaw = raw["Available (yes/no)"];
      const available = availableRaw === "" ? true : !falsy(availableRaw);

      const errors = [];
      if (!name) errors.push("Name is required");
      if (isNaN(price) || price < 0) errors.push("Price must be a number ≥ 0");

      return {
        rowNumber: idx + 2, // +1 for 0-index, +1 for the header row
        name,
        description,
        category: category || "Menu",
        variant,
        price: isNaN(price) ? 0 : price,
        taxEnabled,
        taxRate,
        available,
        errors,
      };
    });
}
