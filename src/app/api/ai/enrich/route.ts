import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, breakerState, enrichArticle, enrichWords } from "@/lib/ai";
import { badRequest, gate, jsonWithRate } from "../_guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  mode: z.enum(["words", "article"]).default("words"),
  /** words mode: raw words to look up */
  words: z.array(z.string().trim().min(1).max(48)).max(30).optional(),
  /** article mode: the passage to mine vocabulary from */
  article: z.string().max(8000).optional(),
  refresh: z.boolean().optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("请求体不是合法 JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return badRequest("参数不合法：mode 必须是 words 或 article");

  const g = gate(request);
  const { mode, words, article, refresh } = parsed.data;

  if (mode === "words") {
    if (!words || words.length === 0) return badRequest("words 模式需要至少 1 个单词");
    const result = await enrichWords(words, {
      refresh: refresh === true,
      blocked: !g.allowed,
    });
    return jsonWithRate(result, g);
  }

  if (!article || article.trim().length < 20) {
    return badRequest("article 模式需要至少 20 字符的文章");
  }
  const result = await enrichArticle(article, {
    refresh: refresh === true,
    blocked: !g.allowed,
  });
  return jsonWithRate(result, g);
}

export async function GET() {
  return NextResponse.json({ configured: aiConfigured(), breaker: breakerState() });
}
