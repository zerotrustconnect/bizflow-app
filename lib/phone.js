// Phone number handling shared by every form that collects a mobile/
// WhatsApp number (Vendors, Customers, My Shop). Numbers are stored as a
// single string, "<dial code> <digits>" (e.g. "+91 9876543210"), which
// keeps tel:/wa.me links working exactly as before while adding a real
// country code instead of assuming everyone is a bare 10-digit India
// number with no code at all.

export const COUNTRIES = [
  { dial: "+91", name: "India", flag: "🇮🇳", digits: 10 },
  { dial: "+1", name: "USA/Canada", flag: "🇺🇸", digits: 10 },
  { dial: "+44", name: "UK", flag: "🇬🇧", digits: 10 },
  { dial: "+971", name: "UAE", flag: "🇦🇪", digits: 9 },
  { dial: "+65", name: "Singapore", flag: "🇸🇬", digits: 8 },
  { dial: "+61", name: "Australia", flag: "🇦🇺", digits: 9 },
  { dial: "+other", name: "Other", flag: "🌐", digits: null },
];

export const DEFAULT_DIAL = "+91";

export function countryFor(dial) {
  return COUNTRIES.find((c) => c.dial === dial) || COUNTRIES[0];
}

// Splits a stored value into { dial, number } for editing. Older records
// were saved as a bare number with no country code (e.g. "9876543210") —
// those default to India (+91) rather than being misread as invalid.
export function parsePhone(value) {
  const raw = String(value || "").trim();
  if (!raw) return { dial: DEFAULT_DIAL, number: "" };
  const match = raw.match(/^(\+\d{1,4})\s*(.*)$/);
  if (match) {
    const dial = COUNTRIES.some((c) => c.dial === match[1]) ? match[1] : "+other";
    return { dial, number: match[2].replace(/\D/g, "") };
  }
  return { dial: DEFAULT_DIAL, number: raw.replace(/\D/g, "") };
}

export function formatPhone(dial, number) {
  const digits = String(number || "").replace(/\D/g, "");
  if (!digits) return "";
  return `${dial} ${digits}`;
}

// A phone field is optional everywhere it's used except "Mobile Number",
// which is separately required — this only checks the *shape* once
// something has been entered.
export function isValidPhone(dial, number) {
  const digits = String(number || "").replace(/\D/g, "");
  if (!digits) return true;
  const c = countryFor(dial);
  if (dial === "+other" || c.digits == null) return digits.length >= 6 && digits.length <= 15;
  return digits.length === c.digits;
}

export function phoneErrorMessage(dial, number) {
  const digits = String(number || "").replace(/\D/g, "");
  if (!digits) return "";
  const c = countryFor(dial);
  if (dial === "+other" || c.digits == null) {
    return digits.length >= 6 && digits.length <= 15 ? "" : "Enter a valid phone number (6–15 digits).";
  }
  return digits.length === c.digits ? "" : `${c.name} numbers need exactly ${c.digits} digits.`;
}

// For wa.me links, which need the country code and number with no "+" or
// spaces (e.g. "919876543210").
export function waNumber(storedValue) {
  return String(storedValue || "").replace(/\D/g, "");
}
