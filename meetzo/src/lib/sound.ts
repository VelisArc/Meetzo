"use client";

// Web Audio API & Haptics Engine for native UI feel without external audio files
let audioCtx: AudioContext | null = null;
let soundMuted = false;
let hasUserInteracted = false;

if (typeof window !== "undefined") {
  try {
    soundMuted = localStorage.getItem("meetzo_sound_muted") === "true";
  } catch {
    // ignore
  }

  const unlockGesture = () => {
    hasUserInteracted = true;
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    window.removeEventListener("pointerdown", unlockGesture);
    window.removeEventListener("keydown", unlockGesture);
    window.removeEventListener("touchstart", unlockGesture);
  };

  window.addEventListener("pointerdown", unlockGesture, { once: true, passive: true });
  window.addEventListener("keydown", unlockGesture, { once: true, passive: true });
  window.addEventListener("touchstart", unlockGesture, { once: true, passive: true });
}

export function isSoundMuted(): boolean {
  return soundMuted;
}

export function toggleSoundMuted(): boolean {
  soundMuted = !soundMuted;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem("meetzo_sound_muted", String(soundMuted));
    } catch {
      // ignore
    }
  }
  return soundMuted;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined" || !hasUserInteracted) return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      try {
        audioCtx = new AudioContextClass();
      } catch {
        return null;
      }
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playHaptic(pattern: number | number[] = 15): void {
  if (soundMuted || !hasUserInteracted) return;
  if (typeof window !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore
    }
  }
}

export function playSound(type: "swipe_like" | "swipe_pass" | "match" | "message_send" | "pop"): void {
  if (soundMuted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === "swipe_like") {
      playHaptic(20);
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (type === "swipe_pass") {
      playHaptic(10);
      osc.type = "triangle";
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.1);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (type === "match") {
      playHaptic([40, 60, 80]);
      // Match chord
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const chordOsc = ctx.createOscillator();
        const chordGain = ctx.createGain();
        chordOsc.type = "sine";
        chordOsc.frequency.setValueAtTime(freq, now + i * 0.06);
        chordGain.gain.setValueAtTime(0.1, now + i * 0.06);
        chordGain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.35);
        chordOsc.connect(chordGain);
        chordGain.connect(ctx.destination);
        chordOsc.start(now + i * 0.06);
        chordOsc.stop(now + i * 0.06 + 0.35);
      });
    } else if (type === "message_send") {
      playHaptic(15);
      osc.type = "sine";
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(900, now + 0.08);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (type === "pop") {
      playHaptic(12);
      osc.type = "sine";
      osc.frequency.setValueAtTime(800, now);
      osc.frequency.exponentialRampToValueAtTime(400, now + 0.05);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.05);
    }
  } catch {
    // AudioContext permission or playback issue ignored
  }
}
