"use client";

import { useMemo } from "react";
import { useAppStore } from "@/store/app";
import { buildQueue, interleave } from "@/lib/srs";
import { todayKey } from "@/lib/utils";
import type { WordEntry } from "@/lib/types";

export function useTodayQueue() {
  const words = useAppStore((s) => s.words);
  const progress = useAppStore((s) => s.progress);
  const settings = useAppStore((s) => s.settings);
  const logs = useAppStore((s) => s.logs);

  return useMemo(() => {
    const map = new Map(Object.entries(progress));
    const newDoneToday = logs.find((l) => l.date === todayKey())?.newCount ?? 0;
    const plan = buildQueue(words, map, {
      dailyNew: settings.dailyNew,
      dailyReview: settings.dailyReview,
      newDoneToday,
    });
    const entries: WordEntry[] = interleave(plan);
    return {
      entries,
      dueCount: plan.due.length,
      freshCount: plan.fresh.length,
      total: entries.length,
      newDoneToday,
    };
  }, [words, progress, settings, logs]);
}
