# Changelog

All notable changes to BizFlowApp are documented here, newest first.

Version format: `YEAR.MAJOR.MINOR.PATCH` (e.g. `2026.1.0.0`). Bump PATCH for
bug fixes, MINOR for new features/tabs, MAJOR for breaking/structural
changes, YEAR only for a new yearly release line.

---

## v2026.1.0.0 — Baseline release

First formally tagged version. Includes everything built up to this point:

**Core operations**
- Point-of-sale (New Sale) with Cash / UPI / Card payments
- Self-order customer kiosk with Razorpay, UPI QR, and pay-at-counter
- Sales History with filters, CSV/PDF export, and inline edit/delete
- Menu Items management with categories, quantity variants, tax, photos,
  stock toggle, and automatic Bestseller badges
- Purchases tracking with automatic inventory updates
- Expenses: OpEx, CapEx (with straight-line depreciation), and a combined
  All Expenses view
- Inventory with low-stock and expiry alerts
- Summary and Analytics dashboards
- Multi-shop support
- Excel backup & restore

**Platform / management tooling (this release)**
- App-wide responsive/mobile pass, including card-style tables on phones so
  action buttons are never clipped
- Custom in-app confirm/prompt dialogs (replacing native browser popups)
- Reusable category manager (add, rename, delete — including built-in
  categories — from one place, everywhere a category picker is used)
- Version tagging workflow (this file + an in-app version display)
- `planTier` setting (`basic` / `full`) — the CapEx/OpEx split can be
  hidden for clients on a simpler plan, everything else stays available

---

## Unreleased

Nothing yet — start a new section here as work continues.
