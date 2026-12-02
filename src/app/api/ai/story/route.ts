import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, breakerState, generateStory } from "@/lib/ai";
import { badRequest, gate, jsonWithRate } from "../_guard";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const schema = z.object({
  words: z.array(z.string().trim().min(1).max(48)).min(5).max(10),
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
    return badRequest("请选择 5~10 个单词");
  }
  const unique = Array.from(new Set(parsed.data.words.map((w) => w.toLowerCase())));
  if (unique.length < 5) {
    return badRequest("请选择至少 5 个不同的单词");
  }

  const g = gate(request);
  const result = await generateStory(unique, {
    refresh: parsed.data.refresh === true,
    blocked: !g.allowed,
  });
  return jsonWithRate(result, g);
}

export async function GET() {
  return NextResponse.json({ configured: aiConfigured(), breaker: breakerState() });
}
