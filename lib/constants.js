export const QUANTITY_OPTIONS = [
  "250 ml", "300 ml", "350 ml", "400 ml", "450 ml", "500 ml", "1 L",
];

// Categories measured in ml (all others use piece counts 1-100)
export const ML_CATEGORIES = ["Fresh Juices", "Fresh Juice", "Flavoured Juices", "Sharbath", "Mojitos", "Mojito"];

export const NUMBER_OPTIONS = Array.from({ length: 100 }, (_, i) => String(i + 1));

export function quantityOptionsFor(category) {
  return ML_CATEGORIES.includes(category) ? QUANTITY_OPTIONS : NUMBER_OPTIONS;
}

export const CATEGORY_OPTIONS = [
  "Add-ons",
  "Brownies & Desserts",
  "Chaat Items",
  "Combos",
  "Cool Drinks",
  "Flavoured Juices",
  "Fresh Juices",
  "Ice Creams & Falooda",
  "Lassi & Buttermilk",
  "Maggi",
  "Milk Shakes",
  "Mojitos",
  "Momo's",
  "Packaged Beverages",
  "Packaged Water",
  "Quick Bites",
  "Sandwiches",
  "Sharbath",
  "Tea & Coffee",
];


export const PURCHASE_CATEGORIES = [
  "Bakery Items",
  "Dairy & Eggs",
  "Fruits & Vegetables",
  "Groceries",
  "Ice Cream & Desserts",
  "Packaged Beverages",
  "Ready-to-Cook & Frozen Foods",
  "Sauces & Spreads",
  "Spices & Seasonings",
  "Syrups & Beverage Mixes",
  "Water & Soda",
];

export const EXPENSE_CATEGORIES = [
  "Electricity",
  "Gas / Fuel",
  "Ingredients",
  "Maintenance",
  "Marketing",
  "Other",
  "Packaging",
  "Rent",
  "Staff",
  "Supplies",
  "Transport",
  "Utilities",
];

// Shared unit list for the purchase item catalog (used both on the
// Purchases form and in the "Manage Categories & Items" modal).
export const PURCHASE_UNITS = ["kg", "g", "litre", "ml", "pcs", "pack", "dozen", "box", "bag", "bottle"];

export const CAPEX_CATEGORIES = [
  "Equipment",
  "Furniture",
  "IT",
  "Renovation",
  "Vehicles",
  "Other",
];

// ---------- Contacts: My Shop + Vendors ----------
export const BUSINESS_TYPES = [
  "Sole Proprietorship",
  "Partnership",
  "Private Limited",
  "LLP",
  "Franchise",
  "Other",
];

export const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir",
  "Ladakh", "Lakshadweep", "Puducherry",
];

// One entry per day, in display order — used to build the Business Hours
// editor and to read back "is the shop open right now".
export const WEEK_DAYS = [
  ["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"],
  ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"],
];

export function defaultShopHours() {
  const h = {};
  for (const [key] of WEEK_DAYS) h[key] = { open: "09:00", close: "22:00", closed: false };
  return h;
}



// Customer menu board: categories in order of customer relevance (not alphabetical).
// Legacy category names are placed next to their new equivalents.
export const MENU_DISPLAY_ORDER = [
  "Fresh Juices", "Fresh Juice",
  "Flavoured Juices",
  "Sharbath",
  "Mojitos", "Mojito",
  "Milk Shakes",
  "Lassi & Buttermilk",
  "Tea & Coffee", "Tea & Hot Drinks",
  "Chaat Items", "Chat Item",
  "Maggi",
  "Momo's",
  "Sandwiches",
  "Quick Bites",
  "Ice Creams & Falooda",
  "Brownies & Desserts",
  "Cool Drinks",
  "Packaged Beverages",
  "Packaged Water",
  "Combos",
  "Add-ons",
];

export function sortForMenuBoard(cats) {
  return [...cats].sort((a, b) => {
    const ia = MENU_DISPLAY_ORDER.indexOf(a);
    const ib = MENU_DISPLAY_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

// Merge a base category list with user-added custom categories (from settings)
export function mergeCats(base, extra) {
  return [...new Set([...(base || []), ...(extra || [])])].sort((a, b) => a.localeCompare(b));
}

// Categories are always shown in alphabetical order
export function sortCategories(cats) {
  return [...cats].sort((a, b) => a.localeCompare(b));
}

// A category list starts as hardcoded "base" values merged with whatever a
// shop has added on top. The first time an owner edits or removes one of
// those base entries via Manage Categories, the settings field is
// "materialized" into the full, authoritative list (base + custom values,
// written out once) and flagged with a companion boolean — from then on the
// settings field alone is the source of truth, so base categories can be
// renamed or deleted just like custom ones.
export function categoriesFullFlag(field) {
  return field + "Full";
}

export function effectiveCategories(base, settings, field) {
  if (settings && settings[categoriesFullFlag(field)]) {
    return sortCategories(settings[field] || []);
  }
  return mergeCats(base, settings ? settings[field] : null);
}

// Payment method buckets shown across Sales / Summary / Analytics.
// Legacy sale docs stored "GPay" (from before Razorpay/UPI-QR were separated
// out) — treat that as the same bucket as "UPI" everywhere it's read.
export const PAYMENT_METHODS = ["Cash", "UPI", "Card"];

export function normalizePayMethod(pm) {
  if (pm === "GPay") return "UPI";
  return pm || "Cash";
}

// True if a document belongs to the currently selected shop.
// Legacy docs (no shopId) count as belonging to the default (first) shop.
export function matchShop(docShopId, selectedShopId, defaultShopId) {
  if (!selectedShopId) return true;
  if (docShopId === selectedShopId) return true;
  if (!docShopId && selectedShopId === defaultShopId) return true;
  return false;
}
