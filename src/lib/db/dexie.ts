"use client";

import Dexie, { type Table } from "dexie";
import type {
  CustomDeck,
  Settings,
  StudyLog,
  WordEntry,
  WordProgress,
} from "@/lib/types";

export type SettingsRow = Settings & { key: string };

export class CetDatabase extends Dexie {
  words!: Table<WordEntry, string>;
  progress!: Table<WordProgress, string>;
  decks!: Table<CustomDeck, string>;
  logs!: Table<StudyLog, string>;
  settings!: Table<SettingsRow, string>;

  constructor() {
    super("cet-focus");
    this.version(1).stores({
      words: "id, book, order, word, [book+order]",
      progress: "id, book, word, nextReviewAt, status, updatedAt, inNotebook",
      decks: "id, updatedAt",
      logs: "id, date, updatedAt",
      settings: "key",
    });
  }
}

let instance: CetDatabase | null = null;

export function getDb(): CetDatabase {
  if (typeof window === "undefined") {
    throw new Error("IndexedDB is only available in the browser");
  }
  if (!instance) instance = new CetDatabase();
  return instance;
}

export const SETTINGS_KEY = "app";
