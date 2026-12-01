"use client";

import { useCallback, useEffect, useRef } from "react";

type SoundKind = "key" | "error" | "success" | "flip";

/**
 * Tiny Web Audio synth for soft mechanical keyboard feedback — no audio assets,
 * everything is generated: a filtered noise click plus a short sine "thock".
 */
export function useKeySound(enabled: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const noiseRef = useRef<AudioBuffer | null>(null);

  const ensureContext = useCallback(() => {
    if (typeof window === "undefined") return null;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!ctxRef.current) ctxRef.current = new Ctor();
    if (ctxRef.current.state === "suspended") void ctxRef.current.resume();
    return ctxRef.current;
  }, []);

  const noiseBuffer = useCallback((ctx: AudioContext) => {
    if (noiseRef.current) return noiseRef.current;
    const length = Math.floor(ctx.sampleRate * 0.05);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
    noiseRef.current = buffer;
    return buffer;
  }, []);

  const play = useCallback(
    (kind: SoundKind = "key") => {
      if (!enabled) return;
      const ctx = ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (kind === "key" || kind === "flip") {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer(ctx);
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = kind === "flip" ? 1400 : 2400;
        filter.Q.value = 0.8;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(kind === "flip" ? 0.05 : 0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
        src.connect(filter).connect(gain).connect(ctx.destination);
        src.start(now);
        src.stop(now + 0.06);

        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(kind === "flip" ? 220 : 150, now);
        oscGain.gain.setValueAtTime(0.035, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
        osc.connect(oscGain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.08);
        return;
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === "error" ? "triangle" : "sine";
      const startFreq = kind === "error" ? 320 : 660;
      const endFreq = kind === "error" ? 180 : 990;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.14);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    },
    [enabled, ensureContext, noiseBuffer],
  );

  useEffect(() => {
    return () => {
      if (ctxRef.current) void ctxRef.current.close();
      ctxRef.current = null;
    };
  }, []);

  return { play };
}
