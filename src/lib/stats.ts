import type { StudyLog, WordProgress } from "./types";
import { todayKey, addDays, startOfDay } from "./utils";

export type DayCell = {
  date: string;
  label: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
};

function levelFor(count: number): DayCell["level"] {
  if (count <= 0) return 0;
  if (count < 10) return 1;
  if (count < 25) return 2;
  if (count < 50) return 3;
  return 4;
}

export function buildHeatmap(logs: StudyLog[], days = 30, now: Date = new Date()): DayCell[] {
  const byDate = new Map(logs.map((l) => [l.date, l]));
  const cells: DayCell[] = [];
  const today = startOfDay(now);
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    const date = todayKey(d);
    const log = byDate.get(date);
    const count = (log?.newCount ?? 0) + (log?.reviewCount ?? 0);
    cells.push({
      date,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      count,
      level: levelFor(count),
      isToday: i === 0,
    });
  }
  return cells;
}

export function computeStreak(logs: StudyLog[], now: Date = new Date()): number {
  const active = new Set(
    logs
      .filter((l) => l.newCount + l.reviewCount > 0)
      .map((l) => l.date),
  );
  if (active.size === 0) return 0;

  let streak = 0;
  let cursor = startOfDay(now);
  // A streak stays alive if yesterday was studied even when today is not yet done.
  if (!active.has(todayKey(cursor))) {
    cursor = addDays(cursor, -1);
    if (!active.has(todayKey(cursor))) return 0;
  }
  while (active.has(todayKey(cursor))) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function aggregateProgress(progress: WordProgress[]) {
  let learning = 0;
  let review = 0;
  let mastered = 0;
  let notebook = 0;
  let favorite = 0;
  let totalReviews = 0;
  let totalCorrect = 0;
  for (const p of progress) {
    if (p.status === "learning") learning++;
    if (p.status === "review") review++;
    if (p.status === "mastered") mastered++;
    if (p.inNotebook) notebook++;
    if (p.favorite) favorite++;
    totalReviews += p.correctCount + p.wrongCount;
    totalCorrect += p.correctCount;
  }
  return {
    learning,
    review,
    mastered,
    notebook,
    favorite,
    totalReviews,
    accuracy: totalReviews === 0 ? 0 : Math.round((totalCorrect / totalReviews) * 100),
  };
}

export function todaySummary(logs: StudyLog[], now: Date = new Date()) {
  const log = logs.find((l) => l.date === todayKey(now));
  return {
    newCount: log?.newCount ?? 0,
    reviewCount: log?.reviewCount ?? 0,
    correct: log?.correct ?? 0,
    wrong: log?.wrong ?? 0,
    total: (log?.newCount ?? 0) + (log?.reviewCount ?? 0),
  };
}
