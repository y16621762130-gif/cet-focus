import { describe, expect, it } from "vitest";
import {
  DEFAULT_EASE,
  MIN_EASE,
  RELEARN_MS,
  applySm2,
  buildQueue,
  interleave,
  newSrsState,
  previewInterval,
  reviewProgress,
} from "../src/lib/srs";
import { makeProgress } from "../src/lib/srs";
import type { WordEntry, WordProgress } from "../src/lib/types";
import { progressKey } from "../src/lib/types";

const DAY = 86_400_000;
const T0 = Date.UTC(2025, 0, 1, 9, 0, 0);

describe("SM-2 core", () => {
  it("first good answer schedules one day out and bumps ease", () => {
    const out = applySm2(newSrsState(), "good", T0);
    expect(out.repetitions).toBe(1);
    expect(out.interval).toBe(1);
    expect(out.nextReviewAt).toBe(T0 + DAY);
    expect(out.easeFactor).toBeCloseTo(DEFAULT_EASE + 0.1, 3);
    expect(out.status).toBe("learning");
  });

  it("second good answer jumps to six days", () => {
    const first = applySm2(newSrsState(), "good", T0);
    const second = applySm2(first, "good", T0 + DAY);
    expect(second.repetitions).toBe(2);
    expect(second.interval).toBe(6);
  });

  it("third good answer multiplies interval by ease factor", () => {
    let state = applySm2(newSrsState(), "good", T0);
    state = applySm2(state, "good", T0 + DAY);
    const third = applySm2(state, "good", T0 + 7 * DAY);
    expect(third.interval).toBe(Math.round(6 * state.easeFactor));
    expect(third.status).toBe("review"); // repetitions 3, interval still below the 21-day mastery bar
  });

  it("lapse resets repetitions and schedules a 10-minute relearn step", () => {
    let state = applySm2(newSrsState(), "good", T0);
    state = applySm2(state, "good", T0 + DAY);
    const lapse = applySm2(state, "again", T0 + 2 * DAY);
    expect(lapse.repetitions).toBe(0);
    expect(lapse.interval).toBe(0);
    expect(lapse.lapses).toBe(1);
    expect(lapse.nextReviewAt).toBe(T0 + 2 * DAY + RELEARN_MS);
    expect(lapse.status).toBe("learning");
  });

  it("ease factor never drops below 1.3 even after repeated failures", () => {
    let state = newSrsState();
    for (let i = 0; i < 25; i++) state = applySm2(state, "again", T0 + i * DAY);
    expect(state.easeFactor).toBe(MIN_EASE);
  });

  it("hard answer uses a smaller multiplier than good", () => {
    const base = applySm2(applySm2(newSrsState(), "good", T0), "good", T0 + DAY);
    const hard = applySm2(base, "hard", T0 + 7 * DAY);
    const good = applySm2(base, "good", T0 + 7 * DAY);
    expect(hard.interval).toBeLessThan(good.interval);
    expect(hard.easeFactor).toBeLessThan(good.easeFactor);
  });

  it("mastered status appears once the interval reaches 21 days", () => {
    let state = applySm2(newSrsState(), "good", T0);
    state = applySm2(state, "good", T0 + DAY);
    let guard = 0;
    while (state.interval < 21 && guard < 20) {
      state = applySm2(state, "good", T0 + guard * DAY);
      guard++;
    }
    expect(state.status).toBe("mastered");
  });

  it("previewInterval is monotonic across grades", () => {
    const state = applySm2(applySm2(newSrsState(), "good", T0), "good", T0 + DAY);
    const hard = previewInterval(state, "hard");
    const good = previewInterval(state, "good");
    expect(hard).toBeLessThan(good);
    expect(hard).toBeGreaterThan(0);
  });
});

describe("progress bookkeeping", () => {
  it("reviewProgress tracks correct/wrong counts and notebook auto-add", () => {
    const p = makeProgress("CET4", "abandon");
    const wrong = reviewProgress(p, "again", { correct: false, now: T0 });
    expect(wrong.wrongCount).toBe(1);
    expect(wrong.correctCount).toBe(0);
    expect(wrong.inNotebook).toBe(true);
    expect(wrong.lastReviewedAt).toBe(T0);
    expect(wrong.updatedAt).toBe(T0);

    const right = reviewProgress(wrong, "good", { correct: true, now: T0 + 1000 });
    expect(right.correctCount).toBe(1);
    expect(right.wrongCount).toBe(1);
    expect(right.inNotebook).toBe(true); // stays in the notebook once added
  });

  it("progressKey is case-insensitive and book scoped", () => {
    expect(progressKey("CET4", "Abandon")).toBe("CET4:abandon");
    expect(progressKey("CET6", "abandon")).not.toBe(progressKey("CET4", "abandon"));
  });
});

describe("queue building", () => {
  const entry = (word: string, order: number): WordEntry => ({
    id: word,
    book: "CET4",
    word,
    phoneticUK: "",
    phoneticUS: "",
    pos: "v.",
    meaning: "释义",
    roots: "",
    mnemonic: "",
    exampleEn: "",
    exampleZh: "",
    cloze: { sentence: "", answer: word, options: [], explanation: "" },
    order,
  });

  it("puts due reviews before new words and respects limits", () => {
    const entries = [
      entry("aa", 1),
      entry("bb", 2),
      entry("cc", 3),
      entry("dd", 4),
      entry("ee", 5),
    ];
    const map = new Map<string, WordProgress>();
    map.set(progressKey("CET4", "aa"), makeProgress("CET4", "aa", { status: "review", repetitions: 2, interval: 6, nextReviewAt: T0 - 1000 }));
    map.set(progressKey("CET4", "bb"), makeProgress("CET4", "bb", { status: "review", repetitions: 2, interval: 6, nextReviewAt: T0 + DAY }));
    map.set(progressKey("CET4", "cc"), makeProgress("CET4", "cc", { status: "new" }));

    const plan = buildQueue(entries, map, { now: T0, dailyNew: 2, dailyReview: 10, newDoneToday: 0 });
    expect(plan.due.map((e) => e.word)).toEqual(["aa"]);
    expect(plan.fresh.map((e) => e.word)).toEqual(["cc", "dd"]);
  });

  it("caps new words by the remaining daily allowance", () => {
    const entries = [entry("aa", 1), entry("bb", 2), entry("cc", 3)];
    const plan = buildQueue(entries, new Map(), { now: T0, dailyNew: 5, dailyReview: 10, newDoneToday: 4 });
    expect(plan.fresh).toHaveLength(1);
  });

  it("interleaves a new word after every four reviews", () => {
    const reviews = Array.from({ length: 8 }, (_, i) => entry(`r${i}`, i));
    const fresh = [entry("n1", 100), entry("n2", 101)];
    const list = interleave({ due: reviews, fresh });
    expect(list.map((e) => e.word)).toEqual(["r0", "r1", "r2", "r3", "n1", "r4", "r5", "r6", "r7", "n2"]);
  });

  it("never loses cards when one side is empty", () => {
    const onlyFresh = interleave({ due: [], fresh: [entry("a", 1), entry("b", 2)] });
    expect(onlyFresh).toHaveLength(2);
    const onlyDue = interleave({ due: [entry("a", 1), entry("b", 2)], fresh: [] });
    expect(onlyDue).toHaveLength(2);
  });
});
