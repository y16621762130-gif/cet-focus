import { NextResponse } from "next/server";
import { z } from "zod";
import { generateSentence, aiConfigured } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  word: z.string().trim().min(1).max(48),
  book: z.string().max(24).optional(),
  /** ask for a brand-new sentence instead of the cached one */
  fresh: z.boolean().optional(),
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
    return NextResponse.json({ error: "缺少单词参数" }, { status: 400 });
  }
  const result = await generateSentence(parsed.data.word, parsed.data.book, {
    fresh: parsed.data.fresh === true,
  });
  return NextResponse.json({ ...result, configured: aiConfigured() });
}

export async function GET() {
  return NextResponse.json({ configured: aiConfigured() });
}
