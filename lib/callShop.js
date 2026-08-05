// "Call Shop" quick action — on a phone, open the dialer directly; on a
// desktop browser there's no dialer to open, so copy the number instead.
// The detection is a pure function (testable without a real browser); the
// actual clipboard/tel: calls are left to the caller since those need a
// real `window`/`navigator`.
const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

export function shouldDialDirectly(userAgent) {
  return MOBILE_UA_RE.test(userAgent || "");
}

// Strips everything but leading "+" and digits — a tel: link or a copied
// number should never include display formatting like spaces/dashes.
export function telHref(phone) {
  const cleaned = String(phone || "").trim().replace(/[^\d+]/g, "");
  return cleaned ? `tel:${cleaned}` : "";
}

// Runs the platform-appropriate action and reports what it did, so the
// caller can show the right feedback ("Opening dialer…" vs "Copied!").
export async function callShop(phone, { userAgent, clipboard } = {}) {
  const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (shouldDialDirectly(ua)) {
    const href = telHref(phone);
    if (href && typeof window !== "undefined") window.location.href = href;
    return { action: "dial", message: "Opening dialer…" };
  }
  const clip = clipboard ?? (typeof navigator !== "undefined" ? navigator.clipboard : null);
  if (clip && phone) {
    await clip.writeText(phone);
    return { action: "copy", message: "Phone number copied!" };
  }
  return { action: "none", message: "" };
}
