import type { CustomDeck, Settings, StudyLog, WordProgress } from "./types";

export type SyncPayload = {
  progress: WordProgress[];
  decks: CustomDeck[];
  logs: StudyLog[];
  settings: Settings | null;
  clientTime: number;
};

export type SyncResponse = {
  progress: WordProgress[];
  decks: CustomDeck[];
  logs: StudyLog[];
  settings: Settings | null;
  serverTime: number;
  stats?: { pushed: number; pulled: number };
};
