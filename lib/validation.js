// Shared input guards used across every form in the app (Vendors,
// Customers, My Shop, Menu Items, Purchases, Expenses/CapEx, Inventory
// prompts) so "no negative numbers, no letters" and "phone number rules"
// behave identically everywhere instead of being re-implemented per form.

// ---------- Numeric fields (quantity, price, amount, %, days, rating) ----------
// HTML's <input type="number"> already blocks most letters while typing,
// but browsers still let through -, +, e/E (scientific notation, e.g.
// "1e5") and arbitrary pasted text. These close both gaps.
export function blockBadNumberKey(e, { allowNegative = false } = {}) {
  const bad = ["e", "E", "+"];
  if (!allowNegative) bad.push("-");
  if (bad.includes(e.key)) e.preventDefault();
}

export function sanitizeNumberPaste(e, { allowNegative = false, allowDecimal = true } = {}) {
  const text = (e.clipboardData || window.clipboardData).getData("text");
  const pattern = allowDecimal
    ? allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/
    : allowNegative ? /^-?\d*$/ : /^\d*$/;
  if (!pattern.test(text.trim())) e.preventDefault();
}

// Spread onto any numeric <input>: <input type="number" min="0" {...numberGuards()} />
export function numberGuards(opts) {
  return {
    onKeyDown: (e) => blockBadNumberKey(e, opts),
    onPaste: (e) => sanitizeNumberPaste(e, opts),
  };
}

// Clamp a raw numeric string to a non-negative number (or null if empty) —
// used right before saving, as a last line of defense against whatever a
// browser might still have let through.
export function nonNegativeOrNull(raw) {
  if (raw === "" || raw === null || raw === undefined) return null;
  const n = Number(raw);
  if (isNaN(n)) return null;
  return Math.max(0, n);
}
export function nonNegativeOrZero(raw) {
  const n = nonNegativeOrNull(raw);
  return n === null ? 0 : n;
}
