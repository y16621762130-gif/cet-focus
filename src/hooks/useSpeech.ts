"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Accent } from "@/lib/types";

/** Free dictionary audio fallback when Web Speech API is unavailable. */
export function dictionaryAudioUrl(word: string, accent: Accent): string {
  const type = accent === "en-GB" ? 1 : 2;
  return `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${type}`;
}

export function useSpeech(accent: Accent) {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    setSupported(true);
    const load = () => {
      voicesRef.current = window.speechSynthesis.getVoices();
    };
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", load);
      window.speechSynthesis.cancel();
    };
  }, []);

  const pickVoice = useCallback((lang: string) => {
    const voices = voicesRef.current.length
      ? voicesRef.current
      : typeof window !== "undefined" && "speechSynthesis" in window
        ? window.speechSynthesis.getVoices()
        : [];
    const exact = voices.find((v) => v.lang.replace("_", "-") === lang);
    if (exact) return exact;
    const prefix = lang.split("-")[0] ?? "en";
    return voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ?? null;
  }, []);

  const playFallback = useCallback(
    (word: string) => {
      try {
        if (!audioRef.current) audioRef.current = new Audio();
        const audio = audioRef.current;
        audio.src = dictionaryAudioUrl(word, accent);
        audio.onplay = () => setSpeaking(true);
        audio.onended = () => setSpeaking(false);
        audio.onerror = () => setSpeaking(false);
        void audio.play().catch(() => setSpeaking(false));
      } catch {
        setSpeaking(false);
      }
    },
    [accent],
  );

  const speak = useCallback(
    (text: string, opts?: { rate?: number; forceFallback?: boolean }) => {
      if (!text) return;
      if (typeof window === "undefined") return;

      const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
      if (!synth || opts?.forceFallback) {
        playFallback(text);
        return;
      }
      try {
        synth.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = accent;
        utter.rate = opts?.rate ?? 0.92;
        utter.pitch = 1;
        const voice = pickVoice(accent);
        if (voice) utter.voice = voice;
        utter.onstart = () => setSpeaking(true);
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => {
          setSpeaking(false);
          playFallback(text);
        };
        synth.speak(utter);
      } catch {
        playFallback(text);
      }
    },
    [accent, pickVoice, playFallback],
  );

  const stop = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (audioRef.current) audioRef.current.pause();
    setSpeaking(false);
  }, []);

  return { speak, stop, supported, speaking };
}
