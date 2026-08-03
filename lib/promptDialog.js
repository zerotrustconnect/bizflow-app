"use client";

// Imperative, promise-based replacement for the browser's native prompt().
// ConfirmProvider (mounted once near the app root) also registers this
// handler; any component can just `await promptDialog("...")` without
// needing context/props plumbed through. Resolves to the entered string,
// or null if cancelled.

let handler = null;

export function registerPromptHandler(fn) {
  handler = fn;
}

export function promptDialog(message, opts = {}) {
  if (!handler) {
    // Fallback so nothing breaks if this is ever called before the
    // provider has mounted.
    return Promise.resolve(typeof window !== "undefined" ? window.prompt(message, opts.defaultValue || "") : null);
  }
  return handler(message, opts);
}
