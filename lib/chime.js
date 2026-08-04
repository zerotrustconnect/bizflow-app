// A short, pleasant "ding" for the sale-confirmation toast — synthesized
// with the Web Audio API so there's no audio file to ship or load. Purely
// a nice-to-have: any failure (no AudioContext, autoplay blocked, etc.) is
// swallowed so it can never interrupt the actual sale flow.
export function playChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now); // A5
    osc.frequency.setValueAtTime(1174.66, now + 0.09); // D6 — quick bell-like lift

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.5);
    osc.onended = () => ctx.close();
  } catch {
    // Sound is optional — never let it block or throw into the sale flow.
  }
}
