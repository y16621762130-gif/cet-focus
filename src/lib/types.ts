export type BookId = "CET4" | "CET6";

export type Cloze = {
  sentence: string;
  answer: string;
  options: string[];
  explanation: string;
};

export type WordEntry = {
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
  cloze: Cloze;
  order: number;
};

export type ProgressStatus = "new" | "learning" | "review" | "mastered";

export type WordProgress = {
  /** `${book}:${word}` — stable local key */
  id: string;
  book: string;
  word: string;
  easeFactor: number;
  interval: number;
  repetitions: number;
  /** epoch ms */
  nextReviewAt: number;
  status: ProgressStatus;
  lapses: number;
  favorite: boolean;
  inNotebook: boolean;
  correctCount: number;
  wrongCount: number;
  lastReviewedAt: number | null;
  /** epoch ms — LWW sync clock */
  updatedAt: number;
};

export type StudyLog = {
  /** `${date}` */
  id: string;
  date: string;
  newCount: number;
  reviewCount: number;
  correct: number;
  wrong: number;
  updatedAt: number;
};

export type CustomWord = {
  word: string;
  meaning: string;
  example?: string;
  phonetic?: string;
};

export type CustomDeck = {
  id: string;
  name: string;
  words: CustomWord[];
  createdAt: number;
  updatedAt: number;
};

export type Accent = "en-US" | "en-GB";

export type Settings = {
  book: BookId;
  dailyNew: number;
  dailyReview: number;
  autoPronounce: boolean;
  accent: Accent;
  keySound: boolean;
  hasOnboarded: boolean;
  updatedAt: number;
};

export const DEFAULT_SETTINGS: Settings = {
  book: "CET4",
  dailyNew: 20,
  dailyReview: 100,
  autoPronounce: true,
  accent: "en-US",
  keySound: true,
  hasOnboarded: false,
  updatedAt: 0,
};

export type SessionCard = {
  entry: WordEntry;
  progress: WordProgress | null;
};

export type SessionResult = {
  word: string;
  book: string;
  correct: boolean;
  grade: "again" | "hard" | "good";
};

export type SyncStatus = "idle" | "syncing" | "synced" | "offline" | "error" | "guest";

export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
};

/**
 * Why a `/api/ai/*` response fell back to its offline engine.
 * `null` (or absent) means the model answered normally.
 */
export type AiFallbackReason =
  | "unconfigured"
  | "auth_error"
  | "quota_or_rate_limit"
  | "timeout"
  | "upstream_error"
  | "client_rate_limit";

/**
 * Every AI response carries this metadata so the UI can tell the learner —
 * honestly — whether they are looking at model output, a cached answer, or the
 * built-in offline engine, and why.
 */
export type AiMeta = {
  /** true when the payload came from the local fallback engine */
  mock: boolean;
  /** true when a previously generated payload was served from AiCache */
  cached?: boolean;
  /** whether AI_API_KEY is present at all */
  configured: boolean;
  fallbackReason?: AiFallbackReason | null;
};

export function progressKey(book: string, word: string): string {
  return `${book}:${word.toLowerCase()}`;
}

export const WORD_BOOKS: { id: BookId; name: string; desc: string }[] = [
  { id: "CET4", name: "CET-4 核心高频", desc: "大学英语四级精选核心词汇" },
  { id: "CET6", name: "CET-6 核心高频", desc: "大学英语六级精选核心词汇" },
];
