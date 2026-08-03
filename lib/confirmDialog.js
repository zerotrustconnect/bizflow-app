"use client";

// Imperative, promise-based replacement for the browser's native confirm().
// ConfirmProvider (mounted once near the app root) registers itself as the
// handler; any component can just `await confirmDialog("...")` without
// needing context/props plumbed through.

let handler = null;

export function registerConfirmHandler(fn) {
  handler = fn;
}

export function confirmDialog(message, opts = {}) {
  if (!handler) {
    // Fallback so nothing breaks if this is ever called before the
    // provider has mounted.
    return Promise.resolve(typeof window !== "undefined" ? window.confirm(message) : false);
  }
  return handler(message, opts);
}
