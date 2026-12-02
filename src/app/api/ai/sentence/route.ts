import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, breakerState, generateSentence } from "@/lib/ai";
import { badRequest, gate, jsonWithRate } from "../_guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  word: z.string().trim().min(1).max(48),
  book: z.string().max(24).optional(),
  /** ask for a brand-new sentence instead of the cached one */
  refresh: z.boolean().optional(),
  /** legacy alias kept so older clients keep working */
  fresh: z.boolean().optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("请求体不是合法 JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return badRequest("缺少单词参数");
  }

  const g = gate(request);
  const result = await generateSentence(parsed.data.word, parsed.data.book, {
    refresh: parsed.data.refresh === true || parsed.data.fresh === true,
    blocked: !g.allowed,
  });
  return jsonWithRate(result, g);
}

export async function GET() {
  return NextResponse.json({
    configured: aiConfigured(),
    breaker: breakerState(),
  });
}
