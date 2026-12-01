import type { ProgressStatus, WordEntry, WordProgress } from "./types";
import { progressKey } from "./types";

/**
 * SM-2 spaced repetition engine (SuperMemo 2), with a three-button grading UI.
 *
 * Grades map onto SM-2 qualities:
 *   again (不认识) -> q=1  : lapse. repetitions reset, 10-minute relearn step
 *   hard  (模糊)   -> q=3  : pass with a reduced multiplier
 *   good  (认识)   -> q=5  : full pass
 *
 * Ease factor update is the canonical SM-2 formula:
 *   EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)), floored at 1.3
 */

export type Grade = "again" | "hard" | "good";

export const GRADE_QUALITY: Record<Grade, number> = {
  again: 1,
  hard: 3,
  good: 5,
};

export const MIN_EASE = 1.3;
export const DEFAULT_EASE = 2.5;
/** How long a lapsed card waits before coming back inside the same session. */
export const RELEARN_MS = 10 * 60 * 1000;
const DAY_MS = 86_400_000;

export type SrsState = {
  easeFactor: number;
  interval: number;
  repetitions: number;
  lapses: number;
};

export type SrsOutcome = SrsState & {
  nextReviewAt: number;
  status: ProgressStatus;
  quality: number;
  /** interval in days used for display */
  intervalDays: number;
};

export function newSrsState(): SrsState {
  return { easeFactor: DEFAULT_EASE, interval: 0, repetitions: 0, lapses: 0 };
}

export function applySm2(state: SrsState, grade: Grade, now: number = Date.now()): SrsOutcome {
  const quality = GRADE_QUALITY[grade];
  let { easeFactor, interval, repetitions, lapses } = state;

  if (!Number.isFinite(easeFactor) || easeFactor <= 0) easeFactor = DEFAULT_EASE;

  if (quality >= 3) {
    repetitions += 1;
    if (repetitions === 1) {
      interval = grade === "hard" ? 1 : 1;
    } else if (repetitions === 2) {
      interval = grade === "hard" ? 3 : 6;
    } else {
      const multiplier = grade === "hard" ? Math.max(1.2, easeFactor * 0.6) : easeFactor;
      interval = Math.max(1, Math.round(interval * multiplier));
    }
  } else {
    repetitions = 0;
    interval = 0;
    lapses += 1;
  }

  easeFactor =
    easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (easeFactor < MIN_EASE) easeFactor = MIN_EASE;
  easeFactor = Math.round(easeFactor * 1000) / 1000;

  const status: ProgressStatus =
    quality < 3
      ? "learning"
      : interval >= 21
        ? "mastered"
        : repetitions <= 1
          ? "learning"
          : "review";

  const nextReviewAt = quality < 3 ? now + RELEARN_MS : now + interval * DAY_MS;

  return { easeFactor, interval, repetitions, lapses, nextReviewAt, status, quality, intervalDays: interval };
}

/** Preview the interval a grade would produce, for the button hints. */
export function previewInterval(state: SrsState, grade: Grade): number {
  return applySm2(state, grade).nextReviewAt - Date.now();
}

export function makeProgress(
  book: string,
  word: string,
  overrides: Partial<WordProgress> = {},
): WordProgress {
  return {
    id: progressKey(book, word),
    book,
    word,
    easeFactor: DEFAULT_EASE,
    interval: 0,
    repetitions: 0,
    nextReviewAt: Date.now(),
    status: "new",
    lapses: 0,
    favorite: false,
    inNotebook: false,
    correctCount: 0,
    wrongCount: 0,
    lastReviewedAt: null,
    updatedAt: Date.now(),
    ...overrides,
  };
}

export function reviewProgress(
  progress: WordProgress,
  grade: Grade,
  opts: { correct: boolean; now?: number },
): WordProgress {
  const now = opts.now ?? Date.now();
  const outcome = applySm2(
    {
      easeFactor: progress.easeFactor,
      interval: progress.interval,
      repetitions: progress.repetitions,
      lapses: progress.lapses,
    },
    grade,
    now,
  );

  return {
    ...progress,
    easeFactor: outcome.easeFactor,
    interval: outcome.interval,
    repetitions: outcome.repetitions,
    lapses: outcome.lapses,
    nextReviewAt: outcome.nextReviewAt,
    status: outcome.status,
    correctCount: progress.correctCount + (opts.correct ? 1 : 0),
    wrongCount: progress.wrongCount + (opts.correct ? 0 : 1),
    inNotebook: progress.inNotebook || !opts.correct,
    lastReviewedAt: now,
    updatedAt: now,
  };
}

export type QueueOptions = {
  now?: number;
  dailyNew: number;
  dailyReview: number;
  /** how many new words this learner already met today */
  newDoneToday: number;
};

export type QueuePlan = {
  due: WordEntry[];
  fresh: WordEntry[];
};

/**
 * Build today's study queue: due reviews first, then new words, with new
 * words interleaved after every 4 reviews so a session never feels like a
 * wall of unfamiliar items.
 */
export function buildQueue(
  entries: WordEntry[],
  progressMap: Map<string, WordProgress>,
  opts: QueueOptions,
): QueuePlan {
  const now = opts.now ?? Date.now();
  const due: WordEntry[] = [];
  const fresh: WordEntry[] = [];

  for (const entry of entries) {
    const p = progressMap.get(progressKey(entry.book, entry.word));
    if (!p || p.status === "new") {
      fresh.push(entry);
      continue;
    }
    // Seen before: only surface it again once its due date has arrived.
    if (p.nextReviewAt <= now) due.push(entry);
  }

  due.sort((a, b) => {
    const pa = progressMap.get(progressKey(a.book, a.word));
    const pb = progressMap.get(progressKey(b.book, b.word));
    return (pa?.nextReviewAt ?? 0) - (pb?.nextReviewAt ?? 0);
  });

  const dueLimit = due.slice(0, Math.max(0, opts.dailyReview));
  const newLimit = fresh
    .sort((a, b) => a.order - b.order)
    .slice(0, Math.max(0, opts.dailyNew - Math.max(0, opts.newDoneToday)));

  return { due: dueLimit, fresh: newLimit };
}

/** Interleave new cards into the review stream: R R R R N R R R R N ... */
export function interleave(plan: QueuePlan): WordEntry[] {
  const out: WordEntry[] = [];
  const reviews = [...plan.due];
  const fresh = [...plan.fresh];
  let reviewStreak = 0;
  while (reviews.length > 0 || fresh.length > 0) {
    const nextReview = reviews[0];
    const nextFresh = fresh[0];
    if (!nextFresh) {
      out.push(reviews.shift() as WordEntry);
      continue;
    }
    if (!nextReview) {
      out.push(fresh.shift() as WordEntry);
      reviewStreak = 0;
      continue;
    }
    if (reviewStreak >= 4) {
      out.push(fresh.shift() as WordEntry);
      reviewStreak = 0;
    } else {
      out.push(reviews.shift() as WordEntry);
      reviewStreak += 1;
    }
  }
  return out;
}

export function countMastered(progressList: WordProgress[]): number {
  return progressList.filter((p) => p.status === "mastered").length;
}

export function isDue(p: WordProgress | null | undefined, now = Date.now()): boolean {
  if (!p) return false;
  return p.status !== "new" && p.nextReviewAt <= now;
}
