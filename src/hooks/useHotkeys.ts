"use client";

import { useEffect, useRef } from "react";

export type HotkeyMap = Record<string, (event: KeyboardEvent) => void>;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

/**
 * Global keyboard shortcuts. Keys are matched case-insensitively against
 * `event.key` ("space" also matches " " and "Spacebar").
 */
export function useHotkeys(map: HotkeyMap, opts?: { allowInInputs?: boolean; enabled?: boolean }) {
  const mapRef = useRef(map);
  mapRef.current = map;

  useEffect(() => {
    if (opts?.enabled === false) return;
    const handler = (event: KeyboardEvent) => {
      if (!opts?.allowInInputs && isTypingTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const raw = event.key;
      const key = raw === " " || raw === "Spacebar" ? "space" : raw.toLowerCase();
      const fn = mapRef.current[key];
      if (fn) {
        event.preventDefault();
        fn(event);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [opts?.allowInInputs, opts?.enabled]);
}
