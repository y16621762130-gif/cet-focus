import "server-only";
import OpenAI from "openai";
import { prisma } from "./prisma";

export type AiSentence = {
  word: string;
  sentence: string;
  translation: string;
  collocations: string[];
  tip: string;
  mock: boolean;
  /** true when the payload came from the AiCache table instead of a fresh call */
  cached?: boolean;
};

export type AiStory = {
  words: string[];
  title: string;
  story: string;
  translation: string;
  mock: boolean;
};

export function aiConfigured(): boolean {
  return Boolean(process.env.AI_API_KEY && process.env.AI_API_KEY.trim().length > 0);
}

function client(): OpenAI {
  return new OpenAI({
    apiKey: process.env.AI_API_KEY ?? "",
    baseURL: process.env.AI_BASE_URL || "https://api.openai.com/v1",
    timeout: 45_000,
    maxRetries: 1,
  });
}

function modelName(): string {
  return process.env.AI_MODEL || "gpt-4o-mini";
}

/**
 * Some gateway models are "thinking" models that burn seconds on reasoning
 * tokens before answering. Vocabulary sentences do not need that, so an
 * optional AI_REASONING_EFFORT (e.g. "low") is forwarded when configured.
 * OpenAI's own endpoints reject the field, so it is only sent when set.
 */
function reasoningParams(): Record<string, unknown> {
  const effort = process.env.AI_REASONING_EFFORT?.trim();
  return effort ? { reasoning_effort: effort } : {};
}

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

async function chatJSON(system: string, user: string, retry = false): Promise<Record<string, unknown>> {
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
  const res = await client().chat.completions.create({
    model: modelName(),
    temperature: retry ? 0.3 : 0.8,
    max_tokens: 1600,
    response_format: { type: "json_object" },
    messages,
    ...reasoningParams(),
  } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);
  const text = res.choices[0]?.message?.content ?? "";
  const parsed = extractJson(text);
  if (parsed) return parsed;
  if (!retry) return chatJSON(system, user, true);
  throw new Error(`AI 返回内容不是合法 JSON：${text.slice(0, 160)}`);
}

/**
 * 结构化输出：优先用 function calling（几乎不受代理/网关丢弃 response_format 的影响），
 * 调用失败时退回纯文本 JSON 解析，两层都失败才抛错交给上层回落内置示例。
 */
async function chatStructured(
  system: string,
  user: string,
  tool: { name: string; description: string; parameters: Record<string, unknown> },
): Promise<Record<string, unknown>> {
  try {
    const res = await client().chat.completions.create({
      model: modelName(),
      temperature: 0.7,
      max_tokens: 1600,
      tools: [{ type: "function", function: tool }],
      tool_choice: { type: "function", function: { name: tool.name } },
      messages: [
        { role: "system", content: `${system}\n必须调用 ${tool.name} 工具来返回结果。` },
        { role: "user", content: user },
      ],
      ...reasoningParams(),
    } as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);
    const call = res.choices[0]?.message?.tool_calls?.[0];
    const args = call && call.type === "function" ? call.function.arguments : "";
    const parsed = args ? extractJson(args) : null;
    if (parsed) return parsed;
  } catch (error) {
    console.error("[ai] tool-call structured output failed, retrying as plain JSON:", error);
  }
  return chatJSON(system, user);
}

const SENTENCE_TOOL = {
  name: "emit_vocab_sentence",
  description: "输出目标词的四六级例句、中文翻译、常用搭配和写作要点",
  parameters: {
    type: "object",
    properties: {
      sentence: { type: "string", description: "15-28 词的地道英文长句，必须包含目标词的原形或屈折形式" },
      translation: { type: "string", description: "该句的准确中文翻译" },
      collocations: { type: "array", items: { type: "string" }, description: "3 条高频搭配（英汉对照）" },
      tip: { type: "string", description: "中文：该词在四六级写作中的使用要点或易错点" },
    },
    required: ["sentence", "translation", "collocations", "tip"],
  },
} as const;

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

/**
 * Read a cached payload. Cache misses and an unreachable AiCache table both
 * return null so generation falls through to the model — the cache is an
 * optimisation, never a dependency.
 */
async function readCache(key: string): Promise<Record<string, unknown> | null> {
  try {
    const row = await prisma.aiCache.findUnique({ where: { key } });
    if (!row) return null;
    // Fire-and-forget hit counter; a failure here must not break the response.
    void prisma.aiCache
      .update({ where: { key }, data: { hits: { increment: 1 } } })
      .catch(() => {});
    const parsed: unknown = JSON.parse(row.payload);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch (error) {
    console.error("[ai] cache read failed:", error);
    return null;
  }
}

async function writeCache(
  key: string,
  kind: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const data = { kind, payload: JSON.stringify(payload), model: modelName() };
  try {
    await prisma.aiCache.upsert({
      where: { key },
      create: { key, ...data },
      update: data,
    });
  } catch (error) {
    console.error("[ai] cache write failed:", error);
  }
}

async function lookupWord(word: string) {
  const lower = word.toLowerCase();
  return prisma.word.findFirst({
    where: { word: lower },
    orderBy: { book: "asc" },
  });
}

const MOCK_INTRO_EN =
  "It was the last week before the exam, and Mia had a notebook full of words that kept slipping away from her.";
const MOCK_INTRO_ZH = "考试前最后一周，米娅的笔记本里写满了总是记不住的单词。";
const MOCK_OUTRO_EN =
  "By the time the lights went out, those words felt less like strangers and more like old friends.";
const MOCK_OUTRO_ZH = "当灯光熄灭时，那些单词不再像陌生人，而更像老朋友。";

export async function buildMockSentence(word: string): Promise<AiSentence> {
  const entry = await lookupWord(word);
  if (entry) {
    return {
      word: entry.word,
      sentence: entry.exampleEn,
      translation: entry.exampleZh,
      collocations: [],
      tip: `${entry.mnemonic}（词根：${entry.roots}）`,
      mock: true,
    };
  }
  return {
    word,
    sentence: `In the reading passage, the author uses "${word}" to describe a situation that many students recognise from their own campus life.`,
    translation: `在这篇阅读文章中，作者用“${word}”来描述一种许多学生都能在自己校园生活中认出的情境。`,
    collocations: [`${word} + n.`, `be ${word} to`, `${word} in`],
    tip: "本地示例：配置 AI_API_KEY 后可获得由大模型实时生成的地道例句与搭配解析。",
    mock: true,
  };
}

export async function buildMockStory(words: string[]): Promise<AiStory> {
  const entries = await prisma.word.findMany({
    where: { word: { in: words.map((w) => w.toLowerCase()) } },
  });
  const byWord = new Map(entries.map((e) => [e.word.toLowerCase(), e]));

  const enParts: string[] = [MOCK_INTRO_EN];
  const zhParts: string[] = [MOCK_INTRO_ZH];
  for (const word of words) {
    const entry = byWord.get(word.toLowerCase());
    if (entry) {
      enParts.push(entry.exampleEn);
      zhParts.push(entry.exampleZh);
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
    mock: true,
  };
}

export async function generateSentence(
  word: string,
  book?: string,
  opts: { fresh?: boolean } = {},
): Promise<AiSentence> {
  const lower = word.trim().toLowerCase();
  const cacheKey = `sentence:${lower}`;

  if (!opts.fresh) {
    const cached = await readCache(cacheKey);
    if (cached && cached.sentence) {
      return {
        word,
        sentence: String(cached.sentence ?? ""),
        translation: String(cached.translation ?? ""),
        collocations: Array.isArray(cached.collocations)
          ? cached.collocations.map(String).slice(0, 4)
          : [],
        tip: String(cached.tip ?? ""),
        mock: false,
        cached: true,
      };
    }
  }

  if (!aiConfigured()) return buildMockSentence(word);

  try {
    const entry = await lookupWord(lower);
    const context = entry
      ? `词性：${entry.pos}；释义：${entry.meaning}；词根：${entry.roots}`
      : `目标词：${word}（${book ?? "CET"} 词汇）`;
    const data = await chatStructured(
      "你是一名中国大学英语四六级写作讲师。sentence 必须是 15-28 词的地道英文长句，难度贴近 CET-4/CET-6 阅读或写作，" +
        "且必须包含目标词的原形或屈折形式；translation 是该句的准确中文翻译；" +
        "collocations 是 3 条高频搭配（英汉对照）；tip 用中文说明该词在四六级写作中的使用要点或易错点。",
      `${context}\n目标词：${word}`,
      SENTENCE_TOOL,
    );
    const payload = {
      sentence: String(data.sentence ?? "").trim() || (await buildMockSentence(word)).sentence,
      translation: String(data.translation ?? "").trim(),
      collocations: Array.isArray(data.collocations) ? data.collocations.map(String).slice(0, 4) : [],
      tip: String(data.tip ?? "").trim(),
    };
    // Only persist a real model answer — never the built-in fallback text.
    if (payload.translation) await writeCache(cacheKey, "sentence", payload);
    return { word, ...payload, mock: false, cached: false };
  } catch (error) {
    console.error("[ai] generateSentence failed, falling back to built-in example:", error);
    return buildMockSentence(word);
  }
}

export async function generateStory(words: string[]): Promise<AiStory> {
  if (!aiConfigured()) return buildMockStory(words);
  try {
    const data = await chatStructured(
      "你是一名英语创意写作教师，为学生编写用于记忆单词的英文微故事。story 约 150 个英文单词，" +
        "必须自然地用上用户给出的每一个目标词（可用屈折形式），故事连贯、有画面感，难度贴近四六级阅读；" +
        "translation 是 story 的完整中文翻译。",
      `目标词（全部必须出现）：${words.join(", ")}`,
      STORY_TOOL,
    );
    const story = String(data.story ?? "").trim();
    if (!story) return buildMockStory(words);
    return {
      words,
      title: String(data.title ?? "A Short Story").trim() || "A Short Story",
      story,
      translation: String(data.translation ?? "").trim(),
      mock: false,
    };
  } catch (error) {
    console.error("[ai] generateStory failed, falling back to built-in story:", error);
    return buildMockStory(words);
  }
}
