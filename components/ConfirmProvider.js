"use client";

import { useEffect, useState } from "react";
import { registerConfirmHandler } from "@/lib/confirmDialog";
import { registerPromptHandler } from "@/lib/promptDialog";
import { numberGuards } from "@/lib/validation";

export default function ConfirmProvider({ children }) {
  // { mode: "confirm" | "prompt", message, title, confirmText, cancelText,
  //   danger, placeholder, defaultValue, required, resolve }
  const [req, setReq] = useState(null);
  const [inputValue, setInputValue] = useState("");

  useEffect(() => {
    registerConfirmHandler(
      (message, opts) =>
        new Promise((resolve) => {
          setReq({ mode: "confirm", message, resolve, ...opts });
        })
    );
    registerPromptHandler(
      (message, opts) =>
        new Promise((resolve) => {
          setInputValue(opts.defaultValue != null ? String(opts.defaultValue) : "");
          setReq({ mode: "prompt", message, resolve, ...opts });
        })
    );
  }, []);

  function close(result) {
    req?.resolve(result);
    setReq(null);
  }

  function submitPrompt(e) {
    e?.preventDefault();
    const v = inputValue.trim();
    if (req.required !== false && !v) return;
    if (req.numeric && v !== "") {
      const n = Number(v);
      if (isNaN(n) || n < (req.min ?? 0)) return;
    }
    close(v);
  }

  if (!req) return children;

  return (
    <>
      {children}
      <div className="kiosk-overlay" onClick={() => close(req.mode === "prompt" ? null : false)}>
        <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
          <p className="confirm-modal-title">{req.title || (req.mode === "prompt" ? "Enter a value" : "Please confirm")}</p>
          {req.message && <p className="confirm-modal-msg">{req.message}</p>}

          {req.mode === "prompt" ? (
            <form onSubmit={submitPrompt}>
              <input
                className="input"
                type={req.numeric ? "number" : "text"}
                inputMode={req.numeric ? "decimal" : undefined}
                min={req.numeric ? (req.min ?? 0) : undefined}
                step={req.numeric ? (req.step ?? "any") : undefined}
                autoFocus
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={req.placeholder || ""}
                style={{ marginBottom: 20 }}
                {...(req.numeric ? numberGuards() : {})}
              />
              <div className="confirm-modal-actions">
                <button type="button" className="btn-small" onClick={() => close(null)}>{req.cancelText || "Cancel"}</button>
                <button type="submit" className="btn">{req.confirmText || "OK"}</button>
              </div>
            </form>
          ) : (
            <div className="confirm-modal-actions">
              <button className="btn-small" onClick={() => close(false)}>{req.cancelText || "Cancel"}</button>
              <button
                className={"btn" + (req.danger ? " btn-danger" : "")}
                onClick={() => close(true)}
                autoFocus
              >
                {req.confirmText || "OK"}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
