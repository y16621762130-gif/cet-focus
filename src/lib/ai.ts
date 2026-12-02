import "server-only";
import OpenAI from "openai";
import { z } from "zod";
import { prisma } from "./prisma";
import type { AiFallbackReason, AiMeta } from "./types";
import {
  analyzeSentenceOffline,
  BANKED_CLOZE_BANK,
  buildClozeVariant,
  enrichWordsOffline,
  extractArticleWordsOffline,
  findConfusables,
  gradeTranslationOffline,
  pickBankedCloze,
  pickTranslationTask,
  TRANSLATION_BANK,
  type BankedClozeQuestion,
  type Confusable,
  type EnrichedWord,
  type SentenceAnalysis,
  type TranslationGrade,
  type TranslationTask,
  type WordLike,
  type WordLookup,
} from "./ai-fallback";

export type { AiFallbackReason, AiMeta };

// ---------------------------------------------------------------- public types

export type AiSentencePayload = {
  word: string;
  sentence: string;
  translation: string;
  collocations: string[];
  tip: string;
  /** 「另一个意思」——一词多义的次要义项 */
  secondaryMeaning?: string;
  /** 形近/易混词辨析 */
  confusables: Confusable[];
};

export type AiSentence = AiSentencePayload & AiMeta;

export type AiStoryPayload = {
  words: string[];
  title: string;
  story: string;
  translation: string;
};

export type AiStory = AiStoryPayload & AiMeta;

export type AiTranslate = AiMeta & {
  action: "prompt" | "grade";
  task: TranslationTask;
  grade?: TranslationGrade;
};

export type AiBankedCloze = AiMeta & BankedClozeQuestion;

export type AiAnalysis = AiMeta & SentenceAnalysis & { sentence: string };

export type AiEnrich = AiMeta & {
  mode: "words" | "article";
  items: EnrichedWord[];
};

export type AiQuizVariant = AiMeta & {
  word: string;
  sentence: string;
  answer: string;
  options: string[];
  explanation: string;
};

// ------------------------------------------------------------- configuration

export function aiConfigured(): boolean {
  return Boolean(process.env.AI_API_KEY && process.env.AI_API_KEY.trim().length > 0);
}

/**
 * 45 s is enough for a sentence or a grading, and short enough that a stuck
 * upstream falls back quickly. A select-word passage is a much larger payload,
 * so that one caller asks for a longer budget explicitly.
 */
const DEFAULT_TIMEOUT_MS = 45_000;

function client(timeoutMs: number = DEFAULT_TIMEOUT_MS): OpenAI {
  return new OpenAI({
    apiKey: process.env.AI_API_KEY ?? "",
    baseURL: process.env.AI_BASE_URL || "https://api.openai.com/v1",
    timeout: timeoutMs,
    maxRetries: 1,
  });
}

function modelName(): string {
  return process.env.AI_MODEL || "gpt-4o-mini";
}

/**
 * Some gateway models are "thinking" models that burn seconds on reasoning
 * tokens before answering. Vocabulary work does not need that, so an optional
 * AI_REASONING_EFFORT (e.g. "low") is forwarded when configured. OpenAI's own
 * endpoints reject the field, so it is only sent when set.
 */
function reasoningParams(override?: string): Record<string, unknown> {
  const effort = (override ?? process.env.AI_REASONING_EFFORT)?.trim();
  return effort ? { reasoning_effort: effort } : {};
}

// ------------------------------------------------------------------- breaker

/**
 * Short circuit breaker. An auth or quota failure will not fix itself within
 * the next request, so retrying it costs the learner 45 seconds of waiting for
 * nothing. After `BREAKER_MS` the next request probes the upstream again.
 */
const BREAKER_MS = 60_000;
let breakerUntil = 0;
let breakerReason: AiFallbackReason | null = null;

export function breakerOpen(now: number = Date.now()): boolean {
  return now < breakerUntil;
}

export function breakerState(now: number = Date.now()): {
  open: boolean;
  reason: AiFallbackReason | null;
  msRemaining: number;
} {
  const open = breakerOpen(now);
  return {
    open,
    reason: open ? breakerReason : null,
    msRemaining: open ? Math.max(0, breakerUntil - now) : 0,
  };
}

function tripBreaker(reason: AiFallbackReason) {
  breakerUntil = Date.now() + BREAKER_MS;
  breakerReason = reason;
  console.warn(`[ai] circuit breaker open for ${BREAKER_MS / 1000}s — reason: ${reason}`);
}

/** Exposed for tests only. */
export function resetAiBreaker() {
  breakerUntil = 0;
  breakerReason = null;
}

// --------------------------------------------------------- error classification

/**
 * Map anything the OpenAI SDK / gateway can throw onto the six fallback
 * reasons the client understands. Never throws.
 */
export function classifyAiError(error: unknown): AiFallbackReason {
  if (!error || typeof error !== "object") {
    return /timeout|timed out/i.test(String(error)) ? "timeout" : "upstream_error";
  }

  const err = error as {
    status?: number;
    statusCode?: number;
    code?: string;
    name?: string;
    message?: string;
    error?: { code?: string; type?: string };
  };

  const status = typeof err.status === "number" ? err.status : typeof err.statusCode === "number" ? err.statusCode : 0;
  const message = String(err.message ?? "").toLowerCase();
  const code = String(err.code ?? err.error?.code ?? "").toLowerCase();
  const name = String(err.name ?? "").toLowerCase();

  if (status === 401 || status === 403) return "auth_error";
  if (status === 402 || status === 429) return "quota_or_rate_limit";
  if (status === 408) return "timeout";

  if (
    name.includes("timeout") ||
    name.includes("abort") ||
    code === "etimedout" ||
    code === "esockettimedout" ||
    code === "err_canceled" ||
    /timeout|timed out|aborted|deadline exceeded/.test(message)
  ) {
    return "timeout";
  }

  // Gateways sometimes report quota problems as a 400 with a message only.
  if (/rate limit|quota|insufficient|balance|credit|billing|exceeded your current/.test(message)) {
    return "quota_or_rate_limit";
  }
  if (/invalid api key|incorrect api key|unauthorized|authentication|api key/.test(message)) {
    return "auth_error";
  }

  return "upstream_error";
}

// ------------------------------------------------------------- model plumbing

/** 从模型输出里尽力提取一个 JSON 对象（兼容 markdown 代码块、前后缀说明文字）。 */
function extractJson(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  const candidates = [cleaned];
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(cleaned.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

/**
 * Some gateways nest the tool arguments one level deep, e.g.
 * `{"emit_vocab_sentence": { "sentence": … }}` or `{"result": { … }}`.
 * The schema then reports every top-level field as missing and a perfectly
 * good answer is discarded. Unwrap a single-object wrapper so the payload is
 * validated as intended.
 */
function unwrapSingleWrapper(obj: Record<string, unknown>): Record<string, unknown> {
  const keys = Object.keys(obj);
  if (keys.length !== 1) return obj;
  const only = obj[keys[0] as string];
  if (only && typeof only === "object" && !Array.isArray(only)) {
    console.warn(`[ai] unwrapped nested payload under "${keys[0]}"`);
    return only as Record<string, unknown>;
  }
  return obj;
}

async function chatJSON(
  system: string,
  user: string,
  retry = false,
  maxTokens = 1600,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  reasoningEffort?: string,
): Promise<Record<string, unknown>> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  if (retry) {
    messages.push({
      role: "user",
      content: "上一次回复不是合法 JSON。请只输出一个 JSON 对象，不要任何解释文字、不要 markdown 代码块。",
    });
  }
  const res = await client(timeoutMs).chat.completions.create({
    model: modelName(),
    temperature: retry ? 0.3 : 0.8,
    max_tokens: maxTokens,
    response_format: { type: "json_object" },
    messages,
    ...reasoningParams(reasoningEffort),
  } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);
  const text = res.choices[0]?.message?.content ?? "";
  const parsed = extractJson(text);
  // An empty object is not a parse failure to JSON.parse, but it carries no
  // payload — treat it like a failure so the retry path runs.
  if (parsed && Object.keys(parsed).length > 0) return unwrapSingleWrapper(parsed);
  if (!retry) return chatJSON(system, user, true, maxTokens, timeoutMs, reasoningEffort);
  throw new Error(`AI 返回内容不是合法 JSON：${text.slice(0, 160)}`);
}

/**
 * 结构化输出：优先用 function calling（几乎不受代理/网关丢弃 response_format 的影响），
 * 调用失败时退回纯文本 JSON 解析，两层都失败才抛错交给上层回落内置内容。
 */
async function chatStructured(
  system: string,
  user: string,
  tool: { name: string; description: string; parameters: Record<string, unknown> },
  maxTokens = 1600,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  reasoningEffort?: string,
): Promise<Record<string, unknown>> {
  try {
    const res = await client(timeoutMs).chat.completions.create({
      model: modelName(),
      temperature: 0.7,
      max_tokens: maxTokens,
      tools: [{ type: "function", function: tool }],
      tool_choice: { type: "function", function: { name: tool.name } },
      messages: [
        { role: "system", content: `${system}\n必须调用 ${tool.name} 工具来返回结果。` },
        { role: "user", content: user },
      ],
      ...reasoningParams(reasoningEffort),
    } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);
    const call = res.choices[0]?.message?.tool_calls?.[0];
    const args = call && call.type === "function" ? call.function.arguments : "";
    const parsed = args ? extractJson(args) : null;
    if (parsed && Object.keys(parsed).length > 0) return unwrapSingleWrapper(parsed);
    // A model can "call" the tool with empty or malformed arguments and still
    // finish normally. That is not an exception, so it used to slide into the
    // JSON fallback without leaving a trace.
    console.warn(
      `[ai] tool call "${tool.name}" returned no usable arguments (${args ? args.slice(0, 120) : "empty"}), falling back to plain JSON`,
    );
  } catch (error) {
    const reason = classifyAiError(error);
    if (reason === "auth_error" || reason === "quota_or_rate_limit" || reason === "timeout") {
      // Retrying a rejected key, an exhausted quota or a timeout only doubles
      // the learner's wait for a result that cannot change.
      throw error;
    }
    console.error("[ai] tool-call structured output failed, retrying as plain JSON:", error);
  }
  // Plain JSON mode carries no schema, so models are free to rename or drop
  // fields. Restate the required names — the tool definition cannot help here.
  const required = (tool.parameters as { required?: unknown }).required;
  const hint =
    Array.isArray(required) && required.length > 0
      ? `\n只输出一个 JSON 对象，不要 markdown 代码块；必须包含这些字段，名称完全一致：${required.join(", ")}。`
      : "";
  return chatJSON(`${system}${hint}`, user, false, maxTokens, timeoutMs, reasoningEffort);
}

// -------------------------------------------------------------------- caching

/**
 * Read a cached payload. Cache misses and an unreachable AiCache table both
 * return null so generation falls through to the model — the cache is an
 * optimisation, never a dependency.
 *
 * A cached payload that no longer matches the current schema is treated as a
 * miss, so a schema change never serves a malformed object to the client.
 */
async function readCache<T>(
  cacheKey: string,
  schema?: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } },
): Promise<T | null> {
  try {
    const row = await prisma.aiCache.findUnique({ where: { cacheKey } });
    if (!row) return null;
    // A payload produced by a different model is not a cache hit: serving the
    // previous model's answer would hide the fact that AI_MODEL was changed.
    if (row.model && row.model !== modelName()) return null;
    void prisma.aiCache
      .update({ where: { cacheKey }, data: { hits: { increment: 1 } } })
      .catch(() => {});
    const parsed: unknown = JSON.parse(row.payload);
    if (!parsed || typeof parsed !== "object") return null;
    if (!schema) return parsed as T;
    const result = schema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch (error) {
    console.error("[ai] cache read failed:", error);
    return null;
  }
}

async function writeCache(
  cacheKey: string,
  kind: string,
  payload: unknown,
): Promise<void> {
  const data = { kind, payload: JSON.stringify(payload), model: modelName() };
  try {
    await prisma.aiCache.upsert({
      where: { cacheKey },
      create: { cacheKey, ...data },
      update: data,
    });
  } catch (error) {
    console.error("[ai] cache write failed:", error);
  }
}

/** Stable short key for long inputs (article bodies, graded answers). */
function hashKey(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}${input.length.toString(36)}`;
}

function sentenceCacheKey(word: string, book?: string): string {
  return `sentence:${book ?? "CET"}:${word.trim().toLowerCase()}`;
}

// ------------------------------------------------------------- the one pipeline

type Guarded<T> = { ok: true; data: T } | { ok: false; reason: AiFallbackReason };

/** Run a model call, converting every failure into a typed fallback reason. */
async function guarded<T>(run: () => Promise<T>): Promise<Guarded<T>> {
  if (!aiConfigured()) return { ok: false, reason: "unconfigured" };
  if (breakerOpen()) return { ok: false, reason: breakerReason ?? "upstream_error" };
  try {
    return { ok: true, data: await run() };
  } catch (error) {
    const reason = classifyAiError(error);
    if (reason === "auth_error" || reason === "quota_or_rate_limit") tripBreaker(reason);
    console.error(`[ai] upstream call failed (${reason}):`, error);
    return { ok: false, reason };
  }
}

type ShapeIssue = { path?: (string | number)[]; message?: string };
type Shape<T> = {
  safeParse: (
    v: unknown,
  ) =>
    | { success: true; data: T }
    | { success: false; error?: { issues?: ShapeIssue[]; message?: string } };
};

/** Compact one-line summary of why a model payload failed validation. */
function describeIssues(error?: { issues?: ShapeIssue[]; message?: string }): string {
  if (!error) return "unknown";
  const issues = error.issues ?? [];
  if (issues.length === 0) return error.message ?? "unknown";
  return issues
    .slice(0, 4)
    .map((i) => `${(i.path ?? []).join(".") || "(root)"}: ${i.message ?? "invalid"}`)
    .join("; ");
}

/**
 * The single path every AI feature takes:
 *
 *   cache → availability check → model → schema validation → (on any failure) fallback
 *
 * Nothing inside throws and nothing returns a 500: a caller always gets a
 * usable payload plus `AiMeta` describing where it came from.
 */
async function runWithFallback<T>(opts: {
  /** when false the caller asked for fresh content and the cache is skipped */
  refresh?: boolean;
  /** true when this client already exceeded its rate limit */
  blocked?: boolean;
  cacheKey?: string;
  cacheKind?: string;
  /** validates model and cache output; a mismatch counts as upstream_error */
  schema: Shape<T>;
  produce: () => Promise<Record<string, unknown>>;
  fallback: () => Promise<T> | T;
}): Promise<{ data: T; meta: AiMeta }> {
  const configured = aiConfigured();

  if (opts.cacheKey && !opts.refresh && !opts.blocked) {
    const hit = await readCache<T>(opts.cacheKey, opts.schema);
    if (hit) {
      return { data: hit, meta: { mock: false, cached: true, configured, fallbackReason: null } };
    }
  }

  const reason: AiFallbackReason | null = opts.blocked
    ? "client_rate_limit"
    : !configured
      ? "unconfigured"
      : breakerOpen()
        ? (breakerReason ?? "upstream_error")
        : null;

  if (reason) {
    return {
      data: await opts.fallback(),
      meta: { mock: true, cached: false, configured, fallbackReason: reason },
    };
  }

  const result = await guarded(opts.produce);
  if (!result.ok) {
    return {
      data: await opts.fallback(),
      meta: { mock: true, cached: false, configured, fallbackReason: result.reason },
    };
  }

  const parsed = opts.schema.safeParse(result.data);
  if (!parsed.success) {
    console.error(
      `[ai] model payload failed schema validation (${describeIssues(parsed.error)}), using fallback`,
    );
    return {
      data: await opts.fallback(),
      meta: { mock: true, cached: false, configured, fallbackReason: "upstream_error" },
    };
  }

  // Only real model answers are persisted — never the built-in fallback text.
  if (opts.cacheKey) await writeCache(opts.cacheKey, opts.cacheKind ?? "generic", parsed.data);

  return {
    data: parsed.data,
    meta: { mock: false, cached: false, configured, fallbackReason: null },
  };
}

// ------------------------------------------------------------------ word pool

/**
 * Lightweight in-process copy of the dictionary, used to build synchronous
 * lookups for the offline engines and to source confusable candidates.
 * 4 900 rows of five short strings is a few hundred KB — far cheaper than a
 * query per token.
 */
const POOL_TTL_MS = 5 * 60_000;
let poolCache: { at: number; rows: WordLike[] } | null = null;

async function wordPool(): Promise<WordLike[]> {
  if (poolCache && Date.now() - poolCache.at < POOL_TTL_MS) return poolCache.rows;
  try {
    const rows = await prisma.word.findMany({
      select: {
        word: true,
        pos: true,
        meaning: true,
        phoneticUK: true,
        phoneticUS: true,
        roots: true,
        mnemonic: true,
        exampleEn: true,
        exampleZh: true,
      },
    });
    poolCache = { at: Date.now(), rows };
    return rows;
  } catch (error) {
    console.error("[ai] word pool load failed:", error);
    return [];
  }
}

async function makeLookup(): Promise<{ lookup: WordLookup; rows: WordLike[] }> {
  const rows = await wordPool();
  const map = new Map(rows.map((r) => [r.word.toLowerCase(), r]));
  return { lookup: (w: string) => map.get(w.toLowerCase()) ?? null, rows };
}

async function lookupWord(word: string) {
  return prisma.word.findFirst({
    where: { word: word.toLowerCase() },
    orderBy: { book: "asc" },
  });
}

/** Exposed for tests only. */
export function resetWordPool() {
  poolCache = null;
}

// ================================================================ 0. sentence

const ConfusableSchema = z.object({
  word: z.string(),
  meaning: z.string(),
  diff: z.string(),
});

const SentenceSchema = z.object({
  sentence: z.string().min(1),
  translation: z.string().default(""),
  collocations: z.array(z.string()).nullish().transform((v) => v ?? []),
  tip: z.string().default(""),
  secondaryMeaning: z.string().nullish().transform((v) => v ?? undefined),
  confusables: z.array(ConfusableSchema).nullish().transform((v) => v ?? []),
});

const SENTENCE_TOOL = {
  name: "emit_vocab_sentence",
  description: "输出目标词的四六级例句、中文翻译、常用搭配、写作要点、次要义项和形近词辨析",
  parameters: {
    type: "object",
    properties: {
      sentence: { type: "string", description: "15-28 词的地道英文长句，必须包含目标词的原形或屈折形式" },
      translation: { type: "string", description: "该句的准确中文翻译" },
      collocations: { type: "array", items: { type: "string" }, description: "3 条高频搭配（英汉对照）" },
      tip: { type: "string", description: "中文：该词在四六级写作中的使用要点或易错点" },
      secondaryMeaning: {
        type: "string",
        description: "中文：该词在四六级范围内较冷门但常考的另一个义项（含一个短例）。若该词只有一个义项则返回空字符串",
      },
      confusables: {
        type: "array",
        description: "2-3 个与该词拼写或词义易混的英文词及其辨析",
        items: {
          type: "object",
          properties: {
            word: { type: "string", description: "易混词原形" },
            meaning: { type: "string", description: "该易混词的中文释义" },
            diff: { type: "string", description: "中文一句话说明两者差别与记忆要点" },
          },
          required: ["word", "meaning", "diff"],
        },
      },
    },
    required: ["sentence", "translation", "collocations", "tip", "confusables"],
  },
} as const;

async function buildMockSentence(
  word: string,
  book?: string,
): Promise<AiSentencePayload> {
  const [entry, { lookup, rows }] = await Promise.all([lookupWord(word), makeLookup()]);
  const confusables = findConfusables(entry?.word ?? word, rows, lookup, 3);

  // Many bulk-imported entries carry an empty exampleEn, so the dictionary hit
  // alone is not enough — an empty sentence would render as a blank card.
  if (entry && entry.exampleEn && entry.exampleEn.trim().length > 0) {
    return {
      word: entry.word,
      sentence: entry.exampleEn,
      translation: entry.exampleZh ?? "",
      collocations: [],
      tip: `${entry.mnemonic}${entry.roots ? `（词根：${entry.roots}）` : ""}`,
      confusables,
    };
  }

  const meaning = entry?.meaning ? `「${entry.meaning}」` : "";
  const pos = entry?.pos ? `${entry.pos} ` : "";
  return {
    word: entry?.word ?? word,
    sentence: `In the reading passage, the author uses "${word}" to describe a situation that many students recognise from their own campus life.`,
    translation: `在这篇阅读文章中，作者用“${word}”来描述一种许多学生都能在自己校园生活中认出的情境。`,
    collocations: [`${word} + n.`, `be ${word} to`, `${word} in`],
    tip: `本地示例：${pos}${word} ${meaning}。配置 AI_API_KEY 后可获得由大模型实时生成的地道例句与搭配解析。${book ? `（词书：${book}）` : ""}`,
    confusables,
  };
}

export async function generateSentence(
  word: string,
  book?: string,
  opts: { refresh?: boolean; blocked?: boolean } = {},
): Promise<AiSentence> {
  const { data, meta } = await runWithFallback<z.infer<typeof SentenceSchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    cacheKey: sentenceCacheKey(word, book),
    cacheKind: "sentence",
    schema: SentenceSchema,
    produce: async () => {
      const entry = await lookupWord(word);
      const context = entry
        ? `词性：${entry.pos}；释义：${entry.meaning}；词根：${entry.roots}`
        : `目标词：${word}（${book ?? "CET"} 词汇）`;
      return chatStructured(
        "你是一名中国大学英语四六级写作讲师。sentence 必须是 15-28 词的地道英文长句，难度贴近 CET-4/CET-6 阅读或写作，" +
          "且必须包含目标词的原形或屈折形式；translation 是该句的准确中文翻译；" +
          "collocations 是 3 条高频搭配（英汉对照）；tip 用中文说明该词在四六级写作中的使用要点或易错点。" +
          "secondaryMeaning 给出该词另一常考义项（无则空字符串）；confusables 给出 2-3 个易混词及中文辨析。",
        `${context}\n目标词：${word}`,
        SENTENCE_TOOL,
      );
    },
    fallback: () => buildMockSentence(word, book),
  });

  return { word, ...data, ...meta };
}

// =================================================================== 1. story

const StorySchema = z.object({
  title: z.string().min(1),
  story: z.string().min(1),
  translation: z.string().default(""),
});

const STORY_TOOL = {
  name: "emit_vocab_story",
  description: "把用户给出的目标词串成一篇用于记忆的英文微故事，并给出完整中文翻译",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", description: "英文标题，不超过 8 个词" },
      story: { type: "string", description: "约 150 个英文单词，必须自然用上每一个目标词" },
      translation: { type: "string", description: "story 的完整中文翻译" },
    },
    required: ["title", "story", "translation"],
  },
} as const;

const MOCK_INTRO_EN =
  "It was the last week before the exam, and Mia had a notebook full of words that kept slipping away from her.";
const MOCK_INTRO_ZH = "考试前最后一周，米娅的笔记本里写满了总是记不住的单词。";
const MOCK_OUTRO_EN =
  "By the time the lights went out, those words felt less like strangers and more like old friends.";
const MOCK_OUTRO_ZH = "当灯光熄灭时，那些单词不再像陌生人，而更像老朋友。";

async function buildMockStory(words: string[]): Promise<AiStoryPayload> {
  const { lookup } = await makeLookup();

  const enParts: string[] = [MOCK_INTRO_EN];
  const zhParts: string[] = [MOCK_INTRO_ZH];
  for (const word of words) {
    const entry = lookup(word);
    if (entry && entry.exampleEn) {
      enParts.push(entry.exampleEn);
      zhParts.push(entry.exampleZh ?? "");
    } else {
      enParts.push(`She repeated "${word}" aloud until the sound of it felt familiar.`);
      zhParts.push(`她大声重复“${word}”，直到这个词的发音变得熟悉。`);
    }
  }
  enParts.push(MOCK_OUTRO_EN);
  zhParts.push(MOCK_OUTRO_ZH);

  return {
    words,
    title: "The Notebook Before the Exam",
    story: enParts.join(" "),
    translation: zhParts.join(""),
  };
}

export async function generateStory(
  words: string[],
  opts: { refresh?: boolean; blocked?: boolean } = {},
): Promise<AiStory> {
  const { data, meta } = await runWithFallback<z.infer<typeof StorySchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    cacheKey: `story:${hashKey(words.map((w) => w.toLowerCase()).sort().join(","))}`,
    cacheKind: "story",
    schema: StorySchema,
    produce: () =>
      chatStructured(
        "你是一名英语创意写作教师，为学生编写用于记忆单词的英文微故事。story 约 150 个英文单词，" +
          "必须自然地用上用户给出的每一个目标词（可用屈折形式），故事连贯、有画面感，难度贴近四六级阅读；" +
          "translation 是 story 的完整中文翻译。",
        `目标词（全部必须出现）：${words.join(", ")}`,
        STORY_TOOL,
      ),
    fallback: () => buildMockStory(words),
  });

  return { ...data, words, ...meta };
}

// =============================================================== 2. translate

const TranslationTaskSchema = z.object({
  id: z.string(),
  topic: z.string(),
  sourceZh: z.string().min(10),
  keywords: z.array(z.string()).default([]),
  passVersion: z.string().default(""),
  highScoreVersion: z.string().default(""),
});

/**
 * Gateways and thinking models occasionally emit a numeric score as a string,
 * or an empty list as null. Those are formatting quirks, not bad answers — the
 * schema tolerates them so a usable grading is not thrown away.
 */
const GradeSchema = z.object({
  score: z.coerce.number(),
  scoreLevel: z.string().default(""),
  usedTargetWords: z.array(z.string()).nullish().transform((v) => v ?? []),
  grammarErrors: z
    .array(z.object({ original: z.string(), fixed: z.string(), reason: z.string() }))
    .nullish()
    .transform((v) => v ?? []),
  upgradedExpressions: z
    .array(z.object({ basic: z.string(), advanced: z.string(), note: z.string() }))
    .nullish()
    .transform((v) => v ?? []),
  passVersion: z.string().default(""),
  highScoreVersion: z.string().default(""),
});

const TRANSLATE_PROMPT_TOOL = {
  name: "emit_translation_task",
  description: "出一道符合四六级汉译英风格的翻译题，并附及格版与高分版参考译文",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string", description: "英文短横线命名的唯一 id" },
      topic: {
        type: "string",
        description: "主题，只能是 culture | tech | society | campus 之一",
      },
      sourceZh: { type: "string", description: "约 100-130 字的中文段落，四六级汉译英真题风格" },
      keywords: {
        type: "array",
        items: { type: "string" },
        description: "4-6 个必须译出的英文关键表达，用于自动评分",
      },
      passVersion: { type: "string", description: "及格水平参考译文（约 12 分）" },
      highScoreVersion: { type: "string", description: "高分水平参考译文（14-15 分）" },
    },
    required: ["id", "topic", "sourceZh", "keywords", "passVersion", "highScoreVersion"],
  },
} as const;

const TRANSLATE_GRADE_TOOL = {
  name: "emit_translation_grade",
  description: "按四六级汉译英 15 分制批改学生译文，指出语法错误与可升级表达，并给出参考译文",
  parameters: {
    type: "object",
    properties: {
      score: { type: "number", description: "0-15 的整数分，四六级 15 分制" },
      scoreLevel: { type: "string", description: "中文档位描述，如「良好 · 折合约 78/106.5 分」" },
      usedTargetWords: { type: "array", items: { type: "string" }, description: "学生译文中成功用上的目标词" },
      grammarErrors: {
        type: "array",
        description: "逐条语法/用词错误",
        items: {
          type: "object",
          properties: {
            original: { type: "string", description: "学生原文片段" },
            fixed: { type: "string", description: "修改后片段" },
            reason: { type: "string", description: "中文说明错误类型" },
          },
          required: ["original", "fixed", "reason"],
        },
      },
      upgradedExpressions: {
        type: "array",
        description: "可升级的表达（低分→高分）",
        items: {
          type: "object",
          properties: {
            basic: { type: "string", description: "学生用的普通表达" },
            advanced: { type: "string", description: "高分替代表达" },
            note: { type: "string", description: "中文说明为什么更好" },
          },
          required: ["basic", "advanced", "note"],
        },
      },
      passVersion: { type: "string", description: "及格水平参考译文" },
      highScoreVersion: { type: "string", description: "高分水平参考译文" },
    },
    required: ["score", "scoreLevel", "usedTargetWords", "grammarErrors", "upgradedExpressions", "passVersion", "highScoreVersion"],
  },
} as const;

export async function generateTranslationTask(
  book?: string,
  targetWords: string[] = [],
  opts: { refresh?: boolean; blocked?: boolean } = {},
): Promise<AiTranslate> {
  const { data, meta } = await runWithFallback<z.infer<typeof TranslationTaskSchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    // One paper per level, kept server-side: opening the lab should not cost
    // ten seconds of generation when nothing has been answered yet. "换一题"
    // passes refresh and gets a fresh prompt.
    cacheKey: `translate:task:${book ?? "CET4"}`,
    cacheKind: "translate",
    schema: TranslationTaskSchema,
    produce: () =>
      chatStructured(
        "你是一名中国大学英语四六级命题老师。请出一道汉译英题：sourceZh 是约 100-130 字的中文段落，" +
          "主题贴近四六级真题（中国文化、科技、社会、校园）；keywords 是 4-6 个必须译出的英文关键表达；" +
          "passVersion 是及格水平参考译文，highScoreVersion 是高分水平参考译文。",
        `难度：${book ?? "CET4"}。${targetWords.length ? `尽量让关键表达覆盖这些词：${targetWords.slice(0, 6).join(", ")}` : ""}`,
        TRANSLATE_PROMPT_TOOL,
        1800,
      ),
    fallback: () => pickTranslationTask(book, targetWords),
  });

  return {
    action: "prompt",
    task: { ...data, topic: data.topic as TranslationTask["topic"] },
    ...meta,
  };
}

export async function gradeTranslation(input: {
  sourceZh: string;
  userEn: string;
  targetWords?: string[];
  taskId?: string;
  blocked?: boolean;
}): Promise<AiTranslate> {
  const known = TRANSLATION_BANK.find((t) => t.id === input.taskId);
  const task: TranslationTask = known ?? {
    id: input.taskId ?? "custom",
    topic: "society",
    sourceZh: input.sourceZh,
    keywords: input.targetWords ?? [],
    passVersion: "",
    highScoreVersion: "",
  };

  const { data, meta } = await runWithFallback<z.infer<typeof GradeSchema>>({
    blocked: input.blocked,
    cacheKey: `translate:grade:${hashKey(input.sourceZh + "\u0000" + input.userEn)}`,
    cacheKind: "translate",
    schema: GradeSchema,
    produce: () =>
      chatStructured(
        "你是一名中国大学英语四六级阅卷老师。请按 15 分制批改学生的汉译英译文：" +
          "score 为 0-15 的整数；scoreLevel 给出中文档位；grammarErrors 逐条列出语法或用词错误（original/fixed/reason）；" +
          "upgradedExpressions 给出可升级表达（basic/advanced/note）；passVersion 与 highScoreVersion 给出参考译文。" +
          "评分要严格但具体，宁可多指出一处可改进之处。",
        `原文：${input.sourceZh}\n\n学生译文：${input.userEn}\n\n` +
          `${input.targetWords?.length ? `须覆盖的目标词：${input.targetWords.join(", ")}` : ""}`,
        TRANSLATE_GRADE_TOOL,
        2000,
      ),
    fallback: () =>
      gradeTranslationOffline({
        sourceZh: input.sourceZh,
        userEn: input.userEn,
        targetWords: input.targetWords,
        task: known,
      }),
  });

  return {
    action: "grade",
    task: { ...task, passVersion: data.passVersion || task.passVersion, highScoreVersion: data.highScoreVersion || task.highScoreVersion },
    grade: data,
    ...meta,
  };
}

// ============================================================ 3. banked cloze

const BankedClozeSchema = z.object({
  id: z.string().default("ai-banked"),
  title: z.string().min(1),
  passage: z.string().min(200),
  // The tool asks for exactly 15 options, but a model that returns 12 usable
  // ones still yields a playable paper — rejecting that would throw away a
  // 30-second generation for a formatting detail.
  wordBank: z
    .array(
      z.object({
        label: z.string(),
        word: z.string(),
        pos: z.string().default(""),
        meaning: z.string().default(""),
      }),
    )
    .min(10)
    .max(20),
  answers: z
    .array(
      z.object({
        index: z.number(),
        label: z.string(),
        word: z.string(),
        posReason: z.string().default(""),
        explanation: z.string().default(""),
      }),
    )
    .length(10),
});

const BANKED_CLOZE_TOOL = {
  name: "emit_banked_cloze",
  description: "生成一篇四六级选词填空（15 选 10）",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string", description: "英文短横线唯一 id" },
      title: { type: "string", description: "英文标题，不超过 10 个词" },
      passage: {
        type: "string",
        description:
          "约 200 个英文单词的短文，难度贴近 CET-6 选词填空。正文中必须恰好出现 10 个空标记 [1] … [10]，每个编号只出现一次",
      },
      wordBank: {
        type: "array",
        description: "正好 15 个选项，label 依次为 A-O",
        items: {
          type: "object",
          properties: {
            label: { type: "string", description: "A-O 的单个字母" },
            word: { type: "string", description: "选项词（原形或屈折形式，与短文中的语法形式一致）" },
            pos: { type: "string", description: "词性缩写，如 n. / v. / adj. / adv." },
            meaning: { type: "string", description: "中文释义" },
          },
          required: ["label", "word", "pos", "meaning"],
        },
      },
      answers: {
        type: "array",
        description: "正好 10 条答案，index 为 1-10",
        items: {
          type: "object",
          properties: {
            index: { type: "number", description: "空格编号 1-10" },
            label: { type: "string", description: "正确答案的选项字母" },
            word: { type: "string", description: "正确答案的单词" },
            posReason: { type: "string", description: "中文：词性/语法判断依据" },
            explanation: { type: "string", description: "中文：语境理解说明" },
          },
          required: ["index", "label", "word", "posReason", "explanation"],
        },
      },
    },
    required: ["id", "title", "passage", "wordBank", "answers"],
  },
} as const;

export async function generateBankedCloze(
  book?: string,
  opts: { refresh?: boolean; blocked?: boolean } = {},
): Promise<AiBankedCloze> {
  const { data, meta } = await runWithFallback<z.infer<typeof BankedClozeSchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    // A paper costs the model ~4k tokens and the learner 20-40 s. Cache one
    // per level so the lab opens instantly; "换一篇" bypasses it.
    cacheKey: `banked-cloze:${book ?? "CET4"}`,
    cacheKind: "banked-cloze",
    schema: BankedClozeSchema,
    produce: async () => {
      const raw = await chatStructured(
        "你是一名中国大学英语四六级命题老师。请生成一篇选词填空：passage 约 200 个英文单词。" +
          "短文正文里必须恰好出现 10 个空标记，[1] 到 [10] 各出现一次、不多不少，直接嵌在被挖空的词的位置上" +
          "（例如 The findings were [1] by later studies.），不要用下划线、括号或空格代替。" +
          "wordBank 正好 15 个选项，label 依次为 A 到 O；answers 正好 10 条，index 从 1 到 10 各一条，" +
          "对应每个空格的正确选项、词性判断依据和语境解释。" +
          "干扰项必须与正确答案同词性且语义上有迷惑性，但语法上不成立。",
        `难度：${book ?? "CET4"}。主题在科技、教育、社会、环境、文化中任选一个。`,
        BANKED_CLOZE_TOOL,
        // A 200-word passage plus 15 options and 10 explanations is a large
        // payload; thinking models also spend part of this budget on reasoning
        // tokens, so a tight cap truncates the JSON mid-object — and the
        // longer output needs more than the default 45 s of wall-clock.
        6000,
        120_000,
        // Composing the paper is ~4k output tokens; thinking tokens add tens of
        // seconds of wall-clock without improving which word fits which blank.
        "low",
      );
      // A paper the UI cannot render must not reach the cache: a stored payload
      // is served back for every later visit, while throwing here falls through
      // to the built-in bank and leaves nothing behind.
      const labelOf = (o: unknown) =>
        o && typeof o === "object" && "label" in o
          ? String((o as { label?: unknown }).label ?? "").trim().toUpperCase()
          : "";
      const passage = typeof raw.passage === "string" ? raw.passage : "";
      const markers = passage.match(/\[\d+\]/g) ?? [];
      const bank = Array.isArray(raw.wordBank) ? raw.wordBank : [];
      const answers = Array.isArray(raw.answers) ? raw.answers : [];
      const labels = new Set(bank.map(labelOf));
      const dangling = answers.filter((a) => !labels.has(labelOf(a)));
      if (markers.length !== 10 || answers.length !== 10 || dangling.length > 0) {
        throw new Error(
          `unusable paper (markers=${markers.length}, answers=${answers.length}, dangling=${dangling.length})`,
        );
      }
      return raw;
    },
    fallback: () => pickBankedCloze(),
  });

  return { ...data, ...meta };
}

// ========================================================= 4. analyze sentence

const AnalysisSchema = z.object({
  mainClause: z.string().default(""),
  translation: z.string().default(""),
  literalTranslation: z.string().default(""),
  clauses: z
    .array(z.object({ text: z.string(), role: z.string(), explanation: z.string() }))
    .nullish()
    .transform((v) => v ?? []),
  keyVocab: z
    .array(
      z.object({
        word: z.string(),
        pos: z.string().default(""),
        meaning: z.string().default(""),
        examNote: z.string().default(""),
      }),
    )
    .nullish()
    .transform((v) => v ?? []),
});

const ANALYZE_TOOL = {
  name: "emit_sentence_analysis",
  description: "拆解一个英文长难句：主句、译文、直译、从句成分与核心词汇",
  parameters: {
    type: "object",
    properties: {
      mainClause: { type: "string", description: "去掉所有修饰成分后的主干（英文）" },
      translation: { type: "string", description: "整句的准确中文译文" },
      literalTranslation: { type: "string", description: "贴近原文语序的直译，帮助理解结构" },
      clauses: {
        type: "array",
        description: "按成分切分，每项给出原文片段、语法角色和中文解释",
        items: {
          type: "object",
          properties: {
            text: { type: "string", description: "原文片段（英文）" },
            role: { type: "string", description: "中文语法角色，如「让步状语从句」" },
            explanation: { type: "string", description: "中文：该成分的作用与理解要点" },
          },
          required: ["text", "role", "explanation"],
        },
      },
      keyVocab: {
        type: "array",
        description: "4-8 个值得记的四六级词汇",
        items: {
          type: "object",
          properties: {
            word: { type: "string", description: "单词原形" },
            pos: { type: "string", description: "词性缩写" },
            meaning: { type: "string", description: "中文释义" },
            examNote: { type: "string", description: "中文：四六级考点或记忆要点" },
          },
          required: ["word", "pos", "meaning", "examNote"],
        },
      },
    },
    required: ["mainClause", "translation", "literalTranslation", "clauses", "keyVocab"],
  },
} as const;

export async function analyzeSentence(
  sentence: string,
  opts: { refresh?: boolean; blocked?: boolean } = {},
): Promise<AiAnalysis> {
  const { data, meta } = await runWithFallback<z.infer<typeof AnalysisSchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    cacheKey: `analyze:${hashKey(sentence.trim())}`,
    cacheKind: "analyze",
    schema: AnalysisSchema,
    produce: () =>
      chatStructured(
        "你是一名四六级长难句精读老师。请把一个英文长句拆解给学生：" +
          "mainClause 是去掉所有修饰成分后的英文主干；translation 是整句准确中文译文；" +
          "literalTranslation 是贴近原文语序的直译；clauses 按成分切分（原文片段 + 中文语法角色 + 中文解释）；" +
          "keyVocab 挑 4-8 个值得记的四六级词汇（词性、释义、考点）。",
        `句子：${sentence}`,
        ANALYZE_TOOL,
        1800,
      ),
    fallback: async () => {
      const { lookup } = await makeLookup();
      return analyzeSentenceOffline(sentence, lookup, 8);
    },
  });

  return { ...data, sentence, ...meta };
}

// ============================================================== 5. enrich

const EnrichSchema = z.object({
  items: z
    .array(
      z.object({
        word: z.string().min(1),
        meaning: z.string().default(""),
        phonetic: z.string().default(""),
        example: z.string().default(""),
      }),
    )
    .min(1),
});

const ENRICH_TOOL = {
  name: "emit_enriched_words",
  description: "为一批英文单词补全中文释义、音标和一个四六级风格例句",
  parameters: {
    type: "object",
    properties: {
      items: {
        type: "array",
        description: "与输入单词一一对应，不要遗漏也不要新增",
        items: {
          type: "object",
          properties: {
            word: { type: "string", description: "单词原形（小写）" },
            meaning: { type: "string", description: "中文释义，多个义项用「；」分隔" },
            phonetic: { type: "string", description: "国际音标，如 /əˈbændən/" },
            example: { type: "string", description: "一个 12-20 词的英文例句，难度贴近四六级" },
          },
          required: ["word", "meaning", "phonetic", "example"],
        },
      },
    },
    required: ["items"],
  },
} as const;

export async function enrichWords(
  words: string[],
  opts: { refresh?: boolean; blocked?: boolean } = {},
): Promise<AiEnrich> {
  const list = words.slice(0, 30);
  const { data, meta } = await runWithFallback<z.infer<typeof EnrichSchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    cacheKey: `enrich:words:${hashKey(list.map((w) => w.toLowerCase()).sort().join(","))}`,
    cacheKind: "enrich",
    schema: EnrichSchema,
    produce: () =>
      chatStructured(
        "你是一名四六级词汇编辑。请为每个输入单词补全：中文释义（多义项用「；」分隔）、国际音标、" +
          "一个 12-20 词的英文例句（含该词，难度贴近四六级）。输出条数必须与输入完全一致。",
        `单词：${list.join(", ")}`,
        ENRICH_TOOL,
        2400,
      ),
    fallback: async () => {
      const { lookup } = await makeLookup();
      return { items: enrichWordsOffline(list, lookup, 30) };
    },
  });

  return { mode: "words", items: data.items, ...meta };
}

const ARTICLE_TOOL = {
  name: "emit_article_vocab",
  description: "从一篇英文文章中挑出最值得四六级考生掌握的核心词汇，并给出释义、音标与原文出处例句",
  parameters: {
    type: "object",
    properties: {
      items: {
        type: "array",
        description: "8-20 个核心词汇，按难度从高到低",
        items: {
          type: "object",
          properties: {
            word: { type: "string", description: "单词原形（小写）" },
            meaning: { type: "string", description: "该词在此文语境下的中文释义" },
            phonetic: { type: "string", description: "国际音标" },
            example: { type: "string", description: "从原文照抄包含该词的那一句" },
          },
          required: ["word", "meaning", "phonetic", "example"],
        },
      },
    },
    required: ["items"],
  },
} as const;

export async function enrichArticle(
  article: string,
  opts: { refresh?: boolean; blocked?: boolean } = {},
): Promise<AiEnrich> {
  const text = article.slice(0, 6000);
  const { data, meta } = await runWithFallback<z.infer<typeof EnrichSchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    cacheKey: `enrich:article:${hashKey(text)}`,
    cacheKind: "enrich",
    schema: EnrichSchema,
    produce: () =>
      chatStructured(
        "你是一名四六级精读老师。请从文章中挑出 8-20 个最值得考生掌握的核心词汇（生僻专有名词除外），" +
          "给出该词在此语境下的中文释义、国际音标，以及从原文中照抄的、包含该词的句子作为例句。",
        `文章：\n${text}`,
        ARTICLE_TOOL,
        2600,
      ),
    fallback: async () => {
      const { lookup } = await makeLookup();
      return { items: extractArticleWordsOffline(text, lookup, 20) };
    },
  });

  return { mode: "article", items: data.items, ...meta };
}

// ========================================================= 6. quiz variant

const QuizVariantSchema = z.object({
  sentence: z.string().min(8),
  answer: z.string().min(1),
  options: z.array(z.string()).length(4),
  explanation: z.string().default(""),
});

const QUIZ_VARIANT_TOOL = {
  name: "emit_quiz_variant",
  description: "为同一个目标词生成一道全新的四选一语境填空题（与考生做错的那道题语境完全不同）",
  parameters: {
    type: "object",
    properties: {
      sentence: { type: "string", description: "包含 ______ 的英文句子，语境与旧题不同" },
      answer: { type: "string", description: "正确答案（必须是目标词）" },
      options: {
        type: "array",
        items: { type: "string" },
        description: "正好 4 个选项，包含正确答案，其余为同词性干扰词",
      },
      explanation: { type: "string", description: "中文：为什么选它、其他选项为什么不行" },
    },
    required: ["sentence", "answer", "options", "explanation"],
  },
} as const;

export async function generateQuizVariant(
  word: string,
  opts: { oldSentence?: string; book?: string; refresh?: boolean; blocked?: boolean } = {},
): Promise<AiQuizVariant> {
  const key = word.trim().toLowerCase();
  const { data, meta } = await runWithFallback<z.infer<typeof QuizVariantSchema>>({
    refresh: opts.refresh,
    blocked: opts.blocked,
    cacheKey: `quiz-variant:${opts.book ?? "CET"}:${key}:${hashKey(opts.oldSentence ?? "")}`,
    cacheKind: "quiz-variant",
    schema: QuizVariantSchema,
    produce: async () => {
      const entry = await lookupWord(key);
      return chatStructured(
        "你是一名四六级词汇教练。学生反复做错同一个词，请为它出一道全新的四选一语境填空题：" +
          "句子语境必须与旧题完全不同；其余 3 个选项必须是同词性、语义相近但语法或搭配上不成立的干扰项；" +
          "explanation 用中文说明为什么选它、其他选项为什么不行。",
        `目标词：${word}${entry ? `（${entry.pos}：${entry.meaning}）` : ""}\n旧题句子：${opts.oldSentence ?? "（无）"}`,
        QUIZ_VARIANT_TOOL,
        1200,
      );
    },
    fallback: async () => {
      const { lookup, rows } = await makeLookup();
      const entry = lookup(word) ?? {
        word,
        pos: "",
        meaning: "",
        exampleEn: opts.oldSentence ?? "",
      };
      const built = buildClozeVariant(entry, rows);
      if (built) return built;
      // Last resort: nothing usable in the dictionary — still return a fair
      // question instead of an error.
      return {
        sentence: `The professor used the word "${word}" ______ in the lecture on language change.`,
        answer: word,
        options: [word, "affect", "effect", "afford"],
        explanation: `本地示例：原词条没有可用例句，因此给出替换练习。正确答案为 ${word}。配置 AI_API_KEY 后可获得个性化的新语境题。`,
      };
    },
  });

  return { ...data, word, ...meta };
}

// --------------------------------------------------------------- rate limiting

export {
  consume,
  clientKey as rateLimitClientKey,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
} from "./rate-limit";

// Re-exported so route handlers can build their own fallbacks without pulling
// the whole engine into scope.
export { BANKED_CLOZE_BANK, TRANSLATION_BANK };
