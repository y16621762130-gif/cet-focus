import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, generateStory } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const schema = z.object({
  words: z.array(z.string().trim().min(1).max(48)).min(5).max(10),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "请选择 5~10 个单词" }, { status: 400 });
  }
  const unique = Array.from(new Set(parsed.data.words.map((w) => w.toLowerCase())));
  if (unique.length < 5) {
    return NextResponse.json({ error: "请选择至少 5 个不同的单词" }, { status: 400 });
  }
  const result = await generateStory(unique);
  return NextResponse.json({ ...result, configured: aiConfigured() });
}
