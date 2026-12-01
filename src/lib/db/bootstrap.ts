"use client";

import { bulkPutWords, countWords, getSettings, getWords } from "./repo";
import type { WordEntry } from "@/lib/types";
import { progressKey } from "@/lib/types";

type ApiWord = {
  id: string;
  book: string;
  word: string;
  phoneticUK: string;
  phoneticUS: string;
  pos: string;
  meaning: string;
  roots: string;
  mnemonic: string;
  exampleEn: string;
  exampleZh: string;
  cloze: string | { sentence: string; answer: string; options: string[]; explanation: string };
  order: number;
};

function normalize(raw: ApiWord): WordEntry {
  let cloze = { sentence: "", answer: raw.word, options: [] as string[], explanation: "" };
  try {
    const parsed = typeof raw.cloze === "string" ? JSON.parse(raw.cloze) : raw.cloze;
    if (parsed && typeof parsed === "object") {
      cloze = {
        sentence: String(parsed.sentence ?? ""),
        answer: String(parsed.answer ?? raw.word),
        options: Array.isArray(parsed.options) ? parsed.options.map(String) : [],
        explanation: String(parsed.explanation ?? ""),
      };
    }
  } catch {
    // keep the empty cloze — the UI simply hides the cloze question for this word
  }
  return {
    id: progressKey(raw.book, raw.word),
    book: raw.book,
    word: raw.word,
    phoneticUK: raw.phoneticUK,
    phoneticUS: raw.phoneticUS,
    pos: raw.pos,
    meaning: raw.meaning,
    roots: raw.roots,
    mnemonic: raw.mnemonic,
    exampleEn: raw.exampleEn,
    exampleZh: raw.exampleZh,
    cloze,
    order: raw.order,
  };
}

async function fetchFromApi(): Promise<WordEntry[] | null> {
  try {
    const res = await fetch("/api/words", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { words?: ApiWord[] };
    if (!data.words || data.words.length === 0) return null;
    return data.words.map(normalize);
  } catch {
    return null;
  }
}

/**
 * Make sure the local IndexedDB holds the built-in vocabulary.
 * Order: existing local cache → server API → bundled seed data.
 * The bundled fallback keeps the app fully usable offline and on a fresh
 * install where the server database has not been seeded yet.
 */
export async function ensureWordsLoaded(force = false): Promise<WordEntry[]> {
  if (!force) {
    const existing = await countWords();
    if (existing > 0) {
      const settings = await getSettings();
      return getWords(settings.book);
    }
  }

  const fromApi = await fetchFromApi();
  if (fromApi && fromApi.length > 0) {
    await bulkPutWords(fromApi);
    const settings = await getSettings();
    return getWords(settings.book);
  }

  const [{ CET4_WORDS }, { CET6_WORDS }] = await Promise.all([
    import("../../../prisma/seed-data/cet4"),
    import("../../../prisma/seed-data/cet6"),
  ]);
  const bundled: WordEntry[] = [
    ...CET4_WORDS.map((w, i) => ({ ...w, book: "CET4", id: progressKey("CET4", w.word), order: i + 1 })),
    ...CET6_WORDS.map((w, i) => ({ ...w, book: "CET6", id: progressKey("CET6", w.word), order: i + 1 })),
  ];
  await bulkPutWords(bundled);
  const settings = await getSettings();
  return bundled
    .filter((w) => w.book === settings.book)
    .sort((a, b) => a.order - b.order);
}
