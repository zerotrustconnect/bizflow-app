"use client";

import { useEffect, useRef, useState } from "react";

// A tablet-friendly searchable dropdown — behaves like a native <select>
// but shows a filter box once opened, so a list of dozens of items stays
// fast to pick from without typing full names. Falls back to showing the
// raw `value` even if it isn't in `options` (keeps old records readable —
// e.g. editing a purchase whose item was later renamed or removed from the
// catalog).
//
// Sizing: the button renders a hidden "sizer" copy of every option label
// stacked in the same CSS grid cell as the visible value. Because grid
// tracks size to their widest item, the button's intrinsic width always
// equals the longest option — measured by the browser with the real font,
// so the selected value can never be truncated and the box never resizes
// when the selection changes. See .searchable-select-value-wrap in
// globals.css.
//
// options: [{ value, label }] or plain strings
// extraOption: optional trailing row (e.g. "➕ Manage categories") that
//   calls onExtra() instead of onChange() when picked.
export default function SearchableSelect({
  value,
  options = [],
  onChange,
  extraOption,
  onExtra,
  placeholder = "Select…",
  disabled = false,
  className = "",
}) {
  const norm = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const rootRef = useRef(null);
  const inputRef = useRef(null);

  const selected = norm.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQ("");
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  function toggle() {
    if (disabled) return;
    setOpen((v) => !v);
  }

  const term = q.trim().toLowerCase();
  const filtered = term ? norm.filter((o) => o.label.toLowerCase().includes(term)) : norm;

  function pick(opt) {
    onChange && onChange(opt.value);
    setOpen(false);
  }

  return (
    <div className={"searchable-select " + className} ref={rootRef}>
      <button
        type="button"
        className={"searchable-select-btn" + (disabled ? " disabled" : "")}
        disabled={disabled}
        onClick={toggle}
      >
        <span className="searchable-select-value-wrap">
          <span className={"searchable-select-value" + (selected || value ? "" : " muted")}>
            {selected ? selected.label : value || placeholder}
          </span>
          {/* Invisible width sizers — never shown, but they set the track
              width to the longest label so nothing is ever cut off. */}
          <span className="searchable-select-sizer" aria-hidden="true">{placeholder}</span>
          {norm.map((o) => (
            <span className="searchable-select-sizer" aria-hidden="true" key={"sz-" + o.value}>
              {o.label}
            </span>
          ))}
        </span>
        <span className="searchable-select-chevron">▾</span>
      </button>
      {open && (
        <div className="searchable-select-panel">
          {norm.length > 6 && (
            <input
              ref={inputRef}
              className="input searchable-select-search"
              placeholder="Search…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
            />
          )}
          <div className="searchable-select-list">
            {filtered.map((o) => (
              <div
                key={o.value}
                className={"searchable-select-opt" + (o.value === value ? " active" : "")}
                onClick={() => pick(o)}
              >
                {o.label}
              </div>
            ))}
            {filtered.length === 0 && <div className="searchable-select-empty">No matches</div>}
            {extraOption && (
              <div
                className="searchable-select-opt searchable-select-extra"
                onClick={() => { setOpen(false); onExtra && onExtra(); }}
              >
                {extraOption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
