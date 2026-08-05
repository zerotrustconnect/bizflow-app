// Export Report — Feature 5. CSV via the same XLSX library already used for
// backups/menu bulk-import (lib/menuBulkImport.js, components/BackupPanel.js),
// PDF via the shared buildReportPdf() used by Sales History/Purchases/Expenses.
//
// "Email Report" has no real backend/email service connected in this app, so
// rather than silently failing it downloads the requested file (so it's
// ready on the device) and opens a mailto: draft with the summary pre-filled
// and a reminder to attach the file. A connected email service (e.g. Gmail)
// would let this attach the file automatically instead.
import * as XLSX from "xlsx";
import { buildReportPdf } from "@/lib/pdf";

export const EXPORT_COLUMNS = [
  { key: "name", header: "Item Name" },
  { key: "category", header: "Category" },
  { key: "stock", header: "Current Stock" },
  { key: "unit", header: "Unit" },
  { key: "reorderPoint", header: "Reorder Point" },
  { key: "status", header: "Status" },
  { key: "expires", header: "Expires" },
  { key: "updatedAt", header: "Last Updated" },
];

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function slugifyShopName(name) {
  const slug = String(name || "")
    .trim()
    .replace(/&/g, " and ")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "bizflow";
}

export function exportInventoryCsv(rows, shopName, columns = EXPORT_COLUMNS) {
  const data = rows.map((r) => {
    const o = {};
    for (const c of columns) o[c.header] = r[c.key] ?? "";
    return o;
  });
  const ws = XLSX.utils.json_to_sheet(data, { header: columns.map((c) => c.header) });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Inventory");
  XLSX.writeFile(wb, `${slugifyShopName(shopName)}-inventory-${todayStr()}.csv`, { bookType: "csv" });
}

export function exportInventoryPdf({ rows, shopName, stats, criticalNames = [], expiringLines = [], columns = EXPORT_COLUMNS }) {
  const totalsLines = [
    `Total Items: ${stats.total}   Critical: ${stats.critical}   Below Reorder Point: ${stats.warning}   Expiring Soon: ${stats.expiring}   Healthy: ${stats.healthy}`,
  ];
  if (criticalNames.length) totalsLines.push(`Needs restocking: ${criticalNames.join(", ")}`);
  if (expiringLines.length) totalsLines.push(`Expiring soon: ${expiringLines.join(", ")}`);

  buildReportPdf({
    shopName,
    title: "Inventory Report",
    periodLabel: "As of " + new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
    totalsLines,
    columns: columns.map((c) => c.header),
    rows: rows.map((r) => columns.map((c) => String(r[c.key] ?? ""))),
    filename: `${slugifyShopName(shopName)}-inventory-report-${todayStr()}.pdf`,
  });
}

function mailtoUrl(recipient, subject, body) {
  return `mailto:${encodeURIComponent(recipient || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Returns a mailto: URL — caller opens it (e.g. window.open) right after
// triggering the CSV/PDF download so both are ready together.
export function buildInventoryEmailDraft({ recipient, format, shopName, stats, criticalNames = [], expiringLines = [] }) {
  const subject = `Inventory Report - ${shopName || "Shop"} - ${todayStr()}`;
  const lines = [
    "Hi,",
    "",
    `Here's the inventory summary for ${shopName || "the shop"} as of ${new Date().toLocaleString("en-IN")}.`,
    "",
    `Total Items: ${stats.total}`,
    `Critical: ${stats.critical}`,
    `Below Reorder Point: ${stats.warning}`,
    `Expiring Soon: ${stats.expiring}`,
    `Healthy: ${stats.healthy}`,
  ];
  if (criticalNames.length) lines.push("", "Needs restocking:", ...criticalNames.map((n) => "- " + n));
  if (expiringLines.length) lines.push("", "Expiring soon:", ...expiringLines.map((n) => "- " + n));
  lines.push(
    "",
    `A ${format.toUpperCase()} file was just downloaded to this device — please attach it to this email before sending.`,
    "",
    "Regards"
  );
  return mailtoUrl(recipient, subject, lines.join("\n"));
}
