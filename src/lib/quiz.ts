import type { WordEntry } from "./types";
import { shuffle } from "./utils";

export type QuestionType = "meaning" | "cloze";

export type QuizQuestion = {
  type: QuestionType;
  prompt: string;
  hint: string;
  options: { key: string; label: string }[];
  answer: string;
  explanation: string;
};

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Build one quiz item. Meaning questions need three same-language distractors:
 * the session pool is used first, then the whole book, so a 1-word notebook
 * session still yields a fair four-option item.
 */
export function buildQuestion(
  entry: WordEntry,
  pool: WordEntry[],
  type: QuestionType,
): QuizQuestion {
  if (type === "cloze" && entry.cloze.options.length === 4) {
    const opts = shuffle(entry.cloze.options, hashString(entry.word));
    return {
      type,
      prompt: entry.cloze.sentence,
      hint: "选择最符合语境的单词",
      options: opts.map((o) => ({ key: o, label: o })),
      answer: entry.cloze.answer,
      explanation: entry.cloze.explanation,
    };
  }

  const sessionPool = pool.filter((e) => e.word !== entry.word);
  const source = sessionPool.length >= 4 ? sessionPool : pool;
  const seen = new Set<string>([entry.meaning]);
  const candidates: string[] = [];
  for (const e of shuffle(source, hashString(entry.word + "d"))) {
    if (e.word === entry.word || seen.has(e.meaning) || !e.meaning) continue;
    seen.add(e.meaning);
    candidates.push(e.meaning);
    if (candidates.length === 3) break;
  }
  const opts = shuffle([entry.meaning, ...candidates], hashString(entry.word + "m"));
  return {
    type: "meaning",
    prompt: entry.word,
    hint: `${entry.pos} · ${entry.phoneticUS}`.trim(),
    options: opts.map((o) => ({ key: o, label: o })),
    answer: entry.meaning,
    explanation: `${entry.word} ${entry.pos} ${entry.meaning}。${entry.mnemonic}`,
  };
}
