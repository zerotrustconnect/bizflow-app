"use client";

// Re-evaluates the shop's open/closed status once a minute so the indicator
// on the My Shop card flips over on its own right at opening/closing time,
// without needing a page refresh. The actual open/closed math lives in
// shopStatusDisplay() (lib/hours.js) — this hook is just "call that again
// every 60s", kept intentionally thin since a setInterval-driven hook isn't
// something node:test can exercise directly (see lib/hours.test.js instead).
import { useEffect, useState } from "react";
import { shopStatusDisplay } from "@/lib/hours";

export function useShopStatus(hours) {
  const [status, setStatus] = useState(() => shopStatusDisplay(hours));

  useEffect(() => {
    setStatus(shopStatusDisplay(hours));
    const id = setInterval(() => setStatus(shopStatusDisplay(hours)), 60 * 1000);
    return () => clearInterval(id);
  }, [hours]);

  return status;
}
