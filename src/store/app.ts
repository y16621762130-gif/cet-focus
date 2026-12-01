"use client";

import { create } from "zustand";
import type {
  CustomDeck,
  Settings,
  SessionUser,
  StudyLog,
  SyncStatus,
  WordEntry,
  WordProgress,
} from "@/lib/types";
import { DEFAULT_SETTINGS, progressKey } from "@/lib/types";
import {
  allDecks,
  allLogs,
  allProgress,
  bumpLog,
  getProgressMap,
  getSettings,
  mergeFromServer,
  putDeck,
  saveSettings,
  upsertProgress,
  upsertProgressMany,
  deleteDeck,
  resetLocalData,
} from "@/lib/db/repo";
import { ensureWordsLoaded } from "@/lib/db/bootstrap";
import { reviewProgress, type Grade } from "@/lib/srs";
import { syncWithServer } from "@/lib/sync";
import { toast } from "sonner";

type AppState = {
  ready: boolean;
  booting: boolean;
  user: SessionUser | null;
  settings: Settings;
  words: WordEntry[];
  wordsByBook: Record<string, WordEntry[]>;
  progress: Record<string, WordProgress>;
  decks: CustomDeck[];
  logs: StudyLog[];
  syncStatus: SyncStatus;
  lastSyncAt: number | null;

  init: () => Promise<void>;
  refreshAll: () => Promise<void>;
  loadBook: (book: string) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  getProgress: (entry: WordEntry) => WordProgress | null;
  review: (entry: WordEntry, grade: Grade, correct: boolean) => Promise<WordProgress>;
  toggleFavorite: (entry: WordEntry) => Promise<void>;
  removeFromNotebook: (entry: WordEntry) => Promise<void>;
  saveDeck: (deck: CustomDeck) => Promise<void>;
  removeDeck: (id: string) => Promise<void>;
  syncNow: (opts?: { silent?: boolean }) => Promise<void>;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (email: string, password: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  resetLocal: () => Promise<void>;
};

let syncTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSync(get: () => AppState) {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const state = get();
    if (state.user) void state.syncNow({ silent: true });
  }, 2500);
}

export const useAppStore = create<AppState>((set, get) => ({
  ready: false,
  booting: false,
  user: null,
  settings: DEFAULT_SETTINGS,
  words: [],
  wordsByBook: {},
  progress: {},
  decks: [],
  logs: [],
  syncStatus: "guest",
  lastSyncAt: null,

  init: async () => {
    if (get().ready || get().booting) return;
    set({ booting: true });
    try {
      const settings = await getSettings();
      const words = await ensureWordsLoaded();
      const [progressRows, decks, logs] = await Promise.all([allProgress(), allDecks(), allLogs()]);
      const progress: Record<string, WordProgress> = {};
      for (const p of progressRows) progress[p.id] = p;

      let wordsByBook: Record<string, WordEntry[]> = {};
      try {
        const { getAllWords } = await import("@/lib/db/repo");
        const everything = await getAllWords();
        wordsByBook = everything.reduce<Record<string, WordEntry[]>>((acc, w) => {
          (acc[w.book] ??= []).push(w);
          return acc;
        }, {});
      } catch {
        wordsByBook = { [settings.book]: words };
      }

      set({
        settings,
        words,
        wordsByBook,
        progress,
        decks,
        logs,
        ready: true,
        booting: false,
      });

      await get().refreshSession();
    } catch (error) {
      console.error("[store.init]", error);
      set({ booting: false, ready: true });
      toast.error("本地数据初始化失败，请检查浏览器是否允许使用 IndexedDB");
    }
  },

  refreshAll: async () => {
    const [settings, progressRows, decks, logs] = await Promise.all([
      getSettings(),
      allProgress(),
      allDecks(),
      allLogs(),
    ]);
    const progress: Record<string, WordProgress> = {};
    for (const p of progressRows) progress[p.id] = p;
    set({ settings, progress, decks, logs });
    await get().loadBook(settings.book);
  },

  loadBook: async (book) => {
    const words = await ensureWordsLoaded();
    const { getAllWords } = await import("@/lib/db/repo");
    const everything = await getAllWords();
    const wordsByBook = everything.reduce<Record<string, WordEntry[]>>((acc, w) => {
      (acc[w.book] ??= []).push(w);
      return acc;
    }, {} as Record<string, WordEntry[]>);
    set({
      words: words.length > 0 && words[0]?.book === book ? words : (wordsByBook[book] ?? []),
      wordsByBook,
    });
  },

  updateSettings: async (patch) => {
    const next = await saveSettings(patch);
    set({ settings: next });
    if (patch.book && patch.book !== get().settings.book) {
      await get().loadBook(patch.book);
    }
    scheduleSync(get);
  },

  getProgress: (entry) => {
    return get().progress[progressKey(entry.book, entry.word)] ?? null;
  },

  review: async (entry, grade, correct) => {
    const key = progressKey(entry.book, entry.word);
    const existing = get().progress[key];
    const base: WordProgress =
      existing ?? {
        id: key,
        book: entry.book,
        word: entry.word,
        easeFactor: 2.5,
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
      };
    const wasNew = !existing || existing.status === "new";
    const updated = reviewProgress(base, grade, { correct });
    await upsertProgress(updated);
    set((state) => ({ progress: { ...state.progress, [key]: updated } }));

    const log = await bumpLog({
      newCount: wasNew ? 1 : 0,
      reviewCount: wasNew ? 0 : 1,
      correct: correct ? 1 : 0,
      wrong: correct ? 0 : 1,
    });
    set((state) => {
      const logs = state.logs.filter((l) => l.id !== log.id);
      return { logs: [...logs, log] };
    });
    scheduleSync(get);
    return updated;
  },

  toggleFavorite: async (entry) => {
    const key = progressKey(entry.book, entry.word);
    const current = get().progress[key];
    const base: WordProgress =
      current ?? {
        id: key,
        book: entry.book,
        word: entry.word,
        easeFactor: 2.5,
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
      };
    const updated: WordProgress = {
      ...base,
      favorite: !base.favorite,
      updatedAt: Date.now(),
    };
    await upsertProgress(updated);
    set((state) => ({ progress: { ...state.progress, [key]: updated } }));
    scheduleSync(get);
  },

  removeFromNotebook: async (entry) => {
    const key = progressKey(entry.book, entry.word);
    const current = get().progress[key];
    if (!current) return;
    const updated: WordProgress = {
      ...current,
      inNotebook: false,
      favorite: false,
      updatedAt: Date.now(),
    };
    await upsertProgress(updated);
    set((state) => ({ progress: { ...state.progress, [key]: updated } }));
    scheduleSync(get);
  },

  saveDeck: async (deck) => {
    const withClock = { ...deck, updatedAt: Date.now() };
    await putDeck(withClock);
    set((state) => ({
      decks: [withClock, ...state.decks.filter((d) => d.id !== deck.id)],
    }));
    scheduleSync(get);
  },

  removeDeck: async (id) => {
    await deleteDeck(id);
    set((state) => ({ decks: state.decks.filter((d) => d.id !== id) }));
    scheduleSync(get);
  },

  syncNow: async (opts) => {
    if (!get().user) {
      set({ syncStatus: "guest" });
      return;
    }
    if (get().syncStatus === "syncing") return;
    set({ syncStatus: "syncing" });
    const result = await syncWithServer();
    if (result.ok) {
      set({ syncStatus: "synced", lastSyncAt: Date.now() });
      await get().refreshAll();
      if (!opts?.silent) {
        toast.success(
          result.pulled > 0
            ? `同步完成：上传 ${result.pushed} 条，合并 ${result.pulled} 条`
            : "同步完成，云端已是最新",
        );
      }
    } else {
      set({ syncStatus: result.offline ? "offline" : "error" });
      if (!opts?.silent) toast.error(result.message ?? "同步失败");
    }
  },

  refreshSession: async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = (await res.json()) as { user: SessionUser | null };
      set({ user: data.user, syncStatus: data.user ? "idle" : "guest" });
      if (data.user) await get().syncNow({ silent: true });
    } catch {
      set({ user: null, syncStatus: "guest" });
    }
  },

  login: async (email, password) => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json()) as { user?: SessionUser; error?: string };
    if (!res.ok || !data.user) return { ok: false, error: data.error ?? "登录失败" };
    set({ user: data.user, syncStatus: "idle" });
    await get().syncNow({ silent: true });
    await get().refreshAll();
    return { ok: true };
  },

  register: async (email, password, name) => {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, name }),
    });
    const data = (await res.json()) as { user?: SessionUser; error?: string };
    if (!res.ok || !data.user) return { ok: false, error: data.error ?? "注册失败" };
    set({ user: data.user, syncStatus: "idle" });
    await get().syncNow({ silent: false });
    await get().refreshAll();
    return { ok: true };
  },

  logout: async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    set({ user: null, syncStatus: "guest", lastSyncAt: null });
    await get().refreshAll();
  },

  resetLocal: async () => {
    await resetLocalData();
    const progress: Record<string, WordProgress> = {};
    set({ progress, logs: [], decks: [] });
    await get().refreshAll();
  },
}));

export async function applyRemoteSnapshot(payload: {
  progress: WordProgress[];
  decks: CustomDeck[];
  logs: StudyLog[];
}) {
  await mergeFromServer(payload);
  await upsertProgressMany(payload.progress);
}
