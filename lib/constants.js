export const QUANTITY_OPTIONS = [
  "250 ml", "300 ml", "350 ml", "400 ml", "450 ml", "500 ml", "1 L",
];

// Categories measured in ml (all others use piece counts 1-100)
export const ML_CATEGORIES = ["Fresh Juices", "Fresh Juice", "Mojitos", "Mojito"];

export const NUMBER_OPTIONS = Array.from({ length: 100 }, (_, i) => String(i + 1));

export function quantityOptionsFor(category) {
  return ML_CATEGORIES.includes(category) ? QUANTITY_OPTIONS : NUMBER_OPTIONS;
}

export const CATEGORY_OPTIONS = [
  "Chaat Items",
  "Fresh Juices",
  "Milkshakes",
  "Mojitos",
  "Maggi",
  "Sandwiches",
  "Quick Bites",
  "Tea & Hot Drinks",
  "Cool Drinks",
  "Packaged Water",
  "Lassi & Buttermilk",
  "Falooda & Ice Cream",
  "Combos",
  "Add-ons",
];

// Sort categories in menu order; unknown ones go last alphabetically
export function sortCategories(cats) {
  return [...cats].sort((a, b) => {
    const ia = CATEGORY_OPTIONS.indexOf(a);
    const ib = CATEGORY_OPTIONS.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

// True if a document belongs to the currently selected shop.
// Legacy docs (no shopId) count as belonging to the default (first) shop.
export function matchShop(docShopId, selectedShopId, defaultShopId) {
  if (!selectedShopId) return true;
  if (docShopId === selectedShopId) return true;
  if (!docShopId && selectedShopId === defaultShopId) return true;
  return false;
}
