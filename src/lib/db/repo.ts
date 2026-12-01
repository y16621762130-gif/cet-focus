"use client";

import { getDb, SETTINGS_KEY, type SettingsRow } from "./dexie";
import { DEFAULT_SETTINGS, progressKey } from "@/lib/types";
import type {
  CustomDeck,
  Settings,
  StudyLog,
  WordEntry,
  WordProgress,
} from "@/lib/types";
import { todayKey } from "@/lib/utils";

export async function getSettings(): Promise<Settings> {
  const db = getDb();
  const row = await db.settings.get(SETTINGS_KEY);
  if (!row) {
    const fresh: SettingsRow = { key: SETTINGS_KEY, ...DEFAULT_SETTINGS, updatedAt: Date.now() };
    await db.settings.put(fresh);
    return stripKey(fresh);
  }
  const { key: _key, ...rest } = row;
  return { ...DEFAULT_SETTINGS, ...rest };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const db = getDb();
  const current = await getSettings();
  const next: Settings = { ...current, ...patch, updatedAt: Date.now() };
  await db.settings.put({ key: SETTINGS_KEY, ...next });
  return next;
}

function stripKey(row: SettingsRow): Settings {
  const { key: _key, ...rest } = row;
  return { ...DEFAULT_SETTINGS, ...rest };
}

export async function getWords(book: string): Promise<WordEntry[]> {
  const db = getDb();
  const rows = await db.words.where("book").equals(book).toArray();
  return rows.sort((a, b) => a.order - b.order);
}

export async function getAllWords(): Promise<WordEntry[]> {
  const db = getDb();
  const rows = await db.words.toArray();
  return rows.sort((a, b) => a.order - b.order);
}

export async function countWords(): Promise<number> {
  const db = getDb();
  return db.words.count();
}

export async function bulkPutWords(words: WordEntry[]): Promise<void> {
  const db = getDb();
  await db.words.bulkPut(words);
}

export async function findWord(word: string, book?: string): Promise<WordEntry | undefined> {
  const db = getDb();
  const lower = word.toLowerCase();
  const rows = await db.words.where("word").equals(lower).toArray();
  if (book) return rows.find((r) => r.book === book) ?? rows[0];
  return rows[0];
}

export async function getProgressMap(): Promise<Map<string, WordProgress>> {
  const db = getDb();
  const rows = await db.progress.toArray();
  return new Map(rows.map((r) => [r.id, r]));
}

export async function getProgress(id: string): Promise<WordProgress | undefined> {
  const db = getDb();
  return db.progress.get(id);
}

export async function upsertProgress(p: WordProgress): Promise<void> {
  const db = getDb();
  await db.progress.put({ ...p, id: progressKey(p.book, p.word) });
}

export async function upsertProgressMany(list: WordProgress[]): Promise<void> {
  const db = getDb();
  await db.progress.bulkPut(list.map((p) => ({ ...p, id: progressKey(p.book, p.word) })));
}

export async function allProgress(): Promise<WordProgress[]> {
  const db = getDb();
  return db.progress.toArray();
}

export async function getNotebook(): Promise<WordProgress[]> {
  const db = getDb();
  const rows = await db.progress.filter((p) => p.inNotebook || p.favorite).toArray();
  return rows.sort((a, b) => b.wrongCount - a.wrongCount || b.updatedAt - a.updatedAt);
}

export async function getDeckById(id: string): Promise<CustomDeck | undefined> {
  const db = getDb();
  return db.decks.get(id);
}

export async function allDecks(): Promise<CustomDeck[]> {
  const db = getDb();
  return (await db.decks.toArray()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putDeck(deck: CustomDeck): Promise<void> {
  const db = getDb();
  await db.decks.put(deck);
}

export async function deleteDeck(id: string): Promise<void> {
  const db = getDb();
  await db.decks.delete(id);
}

export async function allLogs(): Promise<StudyLog[]> {
  const db = getDb();
  return db.logs.toArray();
}

export async function getLog(date: string): Promise<StudyLog | undefined> {
  const db = getDb();
  return db.logs.get(date);
}

export async function bumpLog(delta: {
  newCount?: number;
  reviewCount?: number;
  correct?: number;
  wrong?: number;
}, date = todayKey()): Promise<StudyLog> {
  const db = getDb();
  return db.transaction("rw", db.logs, async () => {
    const existing = await db.logs.get(date);
    const next: StudyLog = {
      id: date,
      date,
      newCount: (existing?.newCount ?? 0) + (delta.newCount ?? 0),
      reviewCount: (existing?.reviewCount ?? 0) + (delta.reviewCount ?? 0),
      correct: (existing?.correct ?? 0) + (delta.correct ?? 0),
      wrong: (existing?.wrong ?? 0) + (delta.wrong ?? 0),
      updatedAt: Date.now(),
    };
    await db.logs.put(next);
    return next;
  });
}

export async function countNewToday(): Promise<number> {
  const log = await getLog(todayKey());
  return log?.newCount ?? 0;
}

export async function localSnapshot(): Promise<{
  progress: WordProgress[];
  decks: CustomDeck[];
  logs: StudyLog[];
  settings: Settings;
}> {
  const db = getDb();
  const [progress, decks, logs, settings] = await Promise.all([
    db.progress.toArray(),
    db.decks.toArray(),
    db.logs.toArray(),
    getSettings(),
  ]);
  return { progress, decks, logs, settings };
}

export async function mergeFromServer(payload: {
  progress?: WordProgress[];
  decks?: CustomDeck[];
  logs?: StudyLog[];
  settings?: Partial<Settings> | null;
}): Promise<{ applied: number }> {
  const db = getDb();
  let applied = 0;
  await db.transaction("rw", db.progress, db.decks, db.logs, db.settings, async () => {
    for (const remote of payload.progress ?? []) {
      const local = await db.progress.get(progressKey(remote.book, remote.word));
      if (!local || remote.updatedAt > local.updatedAt) {
        await db.progress.put({ ...remote, id: progressKey(remote.book, remote.word) });
        applied++;
      }
    }
    for (const remote of payload.decks ?? []) {
      const local = await db.decks.get(remote.id);
      if (!local || remote.updatedAt > local.updatedAt) {
        await db.decks.put(remote);
        applied++;
      }
    }
    for (const remote of payload.logs ?? []) {
      const local = await db.logs.get(remote.id);
      if (!local || remote.updatedAt > local.updatedAt) {
        await db.logs.put(remote);
        applied++;
      }
    }
    if (payload.settings) {
      const local = await getSettings();
      const remoteUpdated = payload.settings.updatedAt ?? 0;
      if (remoteUpdated > (local.updatedAt ?? 0)) {
        const merged: Settings = { ...local, ...payload.settings, updatedAt: remoteUpdated };
        await db.settings.put({ key: SETTINGS_KEY, ...merged });
        applied++;
      }
    }
  });
  return { applied };
}

export async function resetLocalData(): Promise<void> {
  const db = getDb();
  await Promise.all([
    db.progress.clear(),
    db.decks.clear(),
    db.logs.clear(),
  ]);
}
