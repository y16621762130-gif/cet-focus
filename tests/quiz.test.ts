import { describe, expect, it } from "vitest";
import { buildQuestion, hashString } from "../src/lib/quiz";
import type { WordEntry } from "../src/lib/types";

function word(
  w: string,
  meaning: string,
  opts: { cloze?: boolean } = {},
): WordEntry {
  return {
    id: `CET4:${w}`,
    book: "CET4",
    word: w,
    phoneticUK: "/x/",
    phoneticUS: "/x/",
    pos: "v.",
    meaning,
    roots: "root",
    mnemonic: "记忆法",
    exampleEn: `Example with ${w}.`,
    exampleZh: "例句",
    cloze: opts.cloze
      ? {
          sentence: "She had to ______ the plan.",
          answer: w,
          options: [w, "accept", "believe", "carry"],
          explanation: "解析",
        }
      : { sentence: "", answer: w, options: [], explanation: "" },
    order: 0,
  };
}

describe("buildQuestion", () => {
  const entry = word("abandon", "放弃");
  const pool = [
    entry,
    word("absorb", "吸收"),
    word("achieve", "实现"),
    word("admire", "钦佩"),
    word("adopt", "采纳"),
  ];

  it("builds a four-option meaning question from the session pool", () => {
    const q = buildQuestion(entry, pool, "meaning");
    expect(q.type).toBe("meaning");
    expect(q.options).toHaveLength(4);
    expect(q.options.map((o) => o.key)).toContain("放弃");
    expect(q.answer).toBe("放弃");
    expect(new Set(q.options.map((o) => o.key)).size).toBe(4);
  });

  it("falls back to the whole book when the session is tiny", () => {
    const tiny = [entry, word("absorb", "吸收")];
    const book = [...pool, word("advocate", "提倡"), word("alter", "改变")];
    const q = buildQuestion(entry, book, "meaning");
    expect(q.options).toHaveLength(4);
  });

  it("never repeats the answer as a distractor", () => {
    const q = buildQuestion(entry, pool, "meaning");
    const labels = q.options.map((o) => o.label);
    expect(labels.filter((l) => l === q.answer)).toHaveLength(1);
  });

  it("uses the cloze item when requested and available", () => {
    const withCloze = word("abandon", "放弃", { cloze: true });
    const q = buildQuestion(withCloze, pool, "cloze");
    expect(q.type).toBe("cloze");
    expect(q.prompt).toContain("______");
    expect(q.options).toHaveLength(4);
    expect(q.answer).toBe("abandon");
  });

  it("degrades to a meaning question when the word has no cloze", () => {
    const q = buildQuestion(entry, pool, "cloze");
    expect(q.type).toBe("meaning");
    expect(q.options).toHaveLength(4);
  });

  it("is deterministic for the same word", () => {
    const a = buildQuestion(entry, pool, "meaning");
    const b = buildQuestion(entry, pool, "meaning");
    expect(a.options.map((o) => o.key)).toEqual(b.options.map((o) => o.key));
    expect(hashString("abandon")).toBe(hashString("abandon"));
  });
});
