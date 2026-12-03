"use client";

let activeAudioCtx: AudioContext | null = null;
let activeTimer: number | null = null;

function playTonePulse(ctx: AudioContext, freqs: number[], durationSec: number, volume = 0.08) {
  const now = ctx.currentTime;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
  gain.gain.setValueAtTime(volume, now + Math.max(0.05, durationSec - 0.06));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  gain.connect(ctx.destination);

  for (const freq of freqs) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!activeAudioCtx || activeAudioCtx.state === "closed") {
    activeAudioCtx = new Ctor();
  }
  if (activeAudioCtx.state === "suspended") {
    activeAudioCtx.resume().catch(() => {});
  }
  return activeAudioCtx;
}

export function stopCallTone() {
  if (activeTimer !== null && typeof window !== "undefined") {
    window.clearInterval(activeTimer);
    activeTimer = null;
  }
}

export function startIncomingRingtone() {
  if (typeof window === "undefined") return;
  stopCallTone();

  const ringBurst = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTonePulse(ctx, [523.25, 659.25], 0.32, 0.09);
    window.setTimeout(() => {
      const c2 = getAudioContext();
      if (c2) playTonePulse(c2, [587.33, 783.99], 0.42, 0.09);
    }, 380);
  };

  ringBurst();
  activeTimer = window.setInterval(ringBurst, 2200);
}

export function startOutgoingRingback() {
  if (typeof window === "undefined") return;
  stopCallTone();

  const ringbackBurst = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTonePulse(ctx, [440, 480], 0.75, 0.045);
  };

  ringbackBurst();
  activeTimer = window.setInterval(ringbackBurst, 3000);
}
