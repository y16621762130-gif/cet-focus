"use client";

import { useCallback, useMemo, useState } from "react";
import { useAppStore } from "@/store/app";
import type { WordEntry } from "@/lib/types";
import type { Grade } from "@/lib/srs";

const MAX_REQUEUE_PER_WORD = 2;

export type SessionStats = {
  answered: number;
  correct: number;
  wrong: number;
  requeued: number;
};

const ZERO_STATS: SessionStats = { answered: 0, correct: 0, wrong: 0, requeued: 0 };

/**
 * Drives one study session. The queue is frozen by `start()` so that SRS writes
 * mid-session never reshuffle the cards under the learner's fingers.
 */
export function useStudySession() {
  const review = useAppStore((s) => s.review);
  const [queue, setQueue] = useState<WordEntry[]>([]);
  const [cursor, setCursor] = useState(0);
  const [requeued, setRequeued] = useState<Record<string, number>>({});
  const [stats, setStats] = useState<SessionStats>(ZERO_STATS);
  const [lastInterval, setLastInterval] = useState<number | null>(null);
  const [active, setActive] = useState(false);

  const start = useCallback((entries: WordEntry[]) => {
    setQueue(entries);
    setCursor(0);
    setRequeued({});
    setStats(ZERO_STATS);
    setLastInterval(null);
    setActive(true);
  }, []);

  const current = queue[cursor] ?? null;
  const finished = active && current === null;

  const total = useMemo(() => new Set(queue.map((e) => e.id)).size, [queue]);

  const answer = useCallback(
    async (grade: Grade, correct: boolean): Promise<number> => {
      const entry = queue[cursor];
      if (!entry) return 0;

      const updated = await review(entry, grade, correct);
      const intervalMs = Math.max(0, updated.nextReviewAt - Date.now());
      setLastInterval(intervalMs);

      setStats((s) => ({
        answered: s.answered + 1,
        correct: s.correct + (correct ? 1 : 0),
        wrong: s.wrong + (correct ? 0 : 1),
        requeued: s.requeued + (correct ? 0 : 1),
      }));

      if (!correct) {
        const times = requeued[entry.id] ?? 0;
        if (times < MAX_REQUEUE_PER_WORD) {
          setRequeued((r) => ({ ...r, [entry.id]: times + 1 }));
          setQueue((q) => [...q, entry]);
        }
      }

      setCursor((c) => c + 1);
      return intervalMs;
    },
    [queue, cursor, review, requeued],
  );

  const skip = useCallback(() => {
    setCursor((c) => Math.min(c + 1, queue.length));
  }, [queue.length]);

  const restart = useCallback(
    (entries: WordEntry[]) => {
      start(entries);
    },
    [start],
  );

  return {
    active,
    current,
    index: cursor,
    total,
    queueLength: queue.length,
    finished,
    stats,
    lastInterval,
    answer,
    skip,
    start,
    restart,
    progressPct: queue.length === 0 ? 0 : Math.min(100, (cursor / queue.length) * 100),
  };
}
