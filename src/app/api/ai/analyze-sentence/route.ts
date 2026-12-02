import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, analyzeSentence, breakerState } from "@/lib/ai";
import { badRequest, gate, jsonWithRate } from "../_guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  sentence: z.string().trim().min(8).max(500),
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
  if (!parsed.success) {
    return badRequest("请提供 8-500 字符的英文句子");
  }

  const g = gate(request);
  const result = await analyzeSentence(parsed.data.sentence, {
    refresh: parsed.data.refresh === true,
    blocked: !g.allowed,
  });
  return jsonWithRate(result, g);
}

export async function GET() {
  return NextResponse.json({ configured: aiConfigured(), breaker: breakerState() });
}
