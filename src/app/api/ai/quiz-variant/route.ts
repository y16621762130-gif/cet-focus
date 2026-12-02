import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, breakerState, generateQuizVariant } from "@/lib/ai";
import { badRequest, gate, jsonWithRate } from "../_guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  word: z.string().trim().min(1).max(48),
  book: z.string().max(24).optional(),
  /** the question the learner kept getting wrong — the new one must differ */
  oldSentence: z.string().max(500).optional(),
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
  if (!parsed.success) return badRequest("缺少单词参数");

  const g = gate(request);
  const result = await generateQuizVariant(parsed.data.word, {
    oldSentence: parsed.data.oldSentence,
    book: parsed.data.book,
    refresh: parsed.data.refresh === true,
    blocked: !g.allowed,
  });
  return jsonWithRate(result, g);
}

export async function GET() {
  return NextResponse.json({ configured: aiConfigured(), breaker: breakerState() });
}
