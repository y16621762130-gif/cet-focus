"use client";

import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/store/app";
import { buildQueue, interleave } from "@/lib/srs";
import { todayKey } from "@/lib/utils";
import type { CustomWord, WordEntry } from "@/lib/types";
import { progressKey } from "@/lib/types";

export type QueueSource = "today" | "notebook" | "deck";

function stubEntry(book: string, word: string, extra?: Partial<CustomWord>): WordEntry {
  return {
    id: progressKey(book, word),
    book,
    word,
    phoneticUK: extra?.phonetic ?? "",
    phoneticUS: extra?.phonetic ?? "",
    pos: "",
    meaning: extra?.meaning ?? "（自定义词条，暂无释义）",
    roots: "",
    mnemonic: "",
    exampleEn: extra?.example ?? "",
    exampleZh: "",
    cloze: { sentence: "", answer: word, options: [], explanation: "" },
    order: 0,
  };
}

/**
 * Resolves the study queue for the current page from the URL:
 *   /learn/cards                → today's SRS queue (due reviews + new words)
 *   /learn/cards?source=notebook → every word in the notebook / error book
 *   /learn/cards?deck=<id>      → a user-imported custom deck
 */
export function useStudyQueue() {
  const [params, setParams] = useState<{ source: QueueSource; deckId?: string }>({
    source: "today",
  });
  const [resolved, setResolved] = useState(false);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const sourceParam = sp.get("source");
    const deckId = sp.get("deck") ?? undefined;
    if (deckId) setParams({ source: "deck", deckId });
    else if (sourceParam === "notebook") setParams({ source: "notebook" });
    else setParams({ source: "today" });
    setResolved(true);
  }, []);

  const words = useAppStore((s) => s.words);
  const wordsByBook = useAppStore((s) => s.wordsByBook);
  const progress = useAppStore((s) => s.progress);
  const settings = useAppStore((s) => s.settings);
  const logs = useAppStore((s) => s.logs);
  const decks = useAppStore((s) => s.decks);

  return useMemo(() => {
    if (params.source === "notebook") {
      const entries: WordEntry[] = [];
      for (const p of Object.values(progress)) {
        if (!p.inNotebook && !p.favorite) continue;
        const list = wordsByBook[p.book] ?? [];
        const found = list.find((w) => w.word.toLowerCase() === p.word.toLowerCase());
        entries.push(found ?? stubEntry(p.book, p.word));
      }
      entries.sort((a, b) => {
        const pa = progress[progressKey(a.book, a.word)];
        const pb = progress[progressKey(b.book, b.word)];
        return (pb?.wrongCount ?? 0) - (pa?.wrongCount ?? 0);
      });
      return {
        entries,
        dueCount: 0,
        freshCount: 0,
        total: entries.length,
        newDoneToday: 0,
        source: params.source,
        resolved,
      };
    }

    if (params.source === "deck") {
      const deck = decks.find((d) => d.id === params.deckId);
      const entries: WordEntry[] =
        deck?.words.map((w) => stubEntry("CUSTOM", w.word.toLowerCase(), w)) ?? [];
      return {
        entries,
        dueCount: 0,
        freshCount: entries.length,
        total: entries.length,
        newDoneToday: 0,
        source: params.source,
        resolved,
      };
    }

    const map = new Map(Object.entries(progress));
    const newDoneToday = logs.find((l) => l.date === todayKey())?.newCount ?? 0;
    const plan = buildQueue(words, map, {
      dailyNew: settings.dailyNew,
      dailyReview: settings.dailyReview,
      newDoneToday,
    });
    const entries = interleave(plan);
    return {
      entries,
      dueCount: plan.due.length,
      freshCount: plan.fresh.length,
      total: entries.length,
      newDoneToday,
      source: params.source,
      resolved,
    };
  }, [params, words, wordsByBook, progress, settings, logs, decks, resolved]);
}
