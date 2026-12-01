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
  });
}

function modelName(): string {
  return process.env.AI_MODEL || "gpt-4o-mini";
}

async function chatJSON(system: string, user: string): Promise<Record<string, unknown>> {
  const res = await client().chat.completions.create({
    model: modelName(),
    temperature: 0.8,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  const text = res.choices[0]?.message?.content ?? "{}";
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error("AI 返回内容不是合法 JSON");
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

export async function generateSentence(word: string, book?: string): Promise<AiSentence> {
  if (!aiConfigured()) return buildMockSentence(word);
  try {
    const entry = await lookupWord(word);
    const context = entry
      ? `词性：${entry.pos}；释义：${entry.meaning}；词根：${entry.roots}`
      : `目标词：${word}（${book ?? "CET"} 词汇）`;
    const data = await chatJSON(
      "你是一名中国大学英语四六级写作讲师。只输出 JSON，不要输出 markdown 代码块。" +
        '返回格式：{"sentence": string, "translation": string, "collocations": string[], "tip": string}。' +
        "sentence 必须是 15-28 词的地道英文长句，难度贴近 CET-4/CET-6 阅读或写作，且必须包含目标词的原形或屈折形式；" +
        "translation 是该句的准确中文翻译；collocations 是 3 条高频搭配（英文，可带中文注释）；" +
        "tip 用中文说明该词在四六级写作中的使用要点或易错点。",
      `${context}\n目标词：${word}`,
    );
    return {
      word,
      sentence: String(data.sentence ?? "").trim() || (await buildMockSentence(word)).sentence,
      translation: String(data.translation ?? "").trim(),
      collocations: Array.isArray(data.collocations) ? data.collocations.map(String).slice(0, 4) : [],
      tip: String(data.tip ?? "").trim(),
      mock: false,
    };
  } catch {
    return buildMockSentence(word);
  }
}

export async function generateStory(words: string[]): Promise<AiStory> {
  if (!aiConfigured()) return buildMockStory(words);
  try {
    const data = await chatJSON(
      "你是一名英语创意写作教师，为学生编写用于记忆单词的英文微故事。只输出 JSON，不要输出 markdown 代码块。" +
        '返回格式：{"title": string, "story": string, "translation": string}。' +
        "story 约 150 个英文单词，必须自然地用上用户给出的每一个目标词（可用屈折形式），故事连贯、有画面感，难度贴近四六级阅读；" +
        "translation 是 story 的完整中文翻译。",
      `目标词（全部必须出现）：${words.join(", ")}`,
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
  } catch {
    return buildMockStory(words);
  }
}
