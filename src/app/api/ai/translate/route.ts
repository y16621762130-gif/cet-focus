import { NextResponse } from "next/server";
import { z } from "zod";
import {
  aiConfigured,
  breakerState,
  generateTranslationTask,
  gradeTranslation,
  TRANSLATION_BANK,
} from "@/lib/ai";
import { badRequest, gate, jsonWithRate } from "../_guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  action: z.enum(["prompt", "grade"]).default("prompt"),
  book: z.string().max(24).optional(),
  /** words the learner is currently weak on — the prompt tries to include them */
  targetWords: z.array(z.string().trim().min(1).max(48)).max(30).optional(),
  /** grade mode: the Chinese source the learner was translating */
  sourceZh: z.string().max(2000).optional(),
  /** grade mode: the learner's English translation */
  userEn: z.string().max(6000).optional(),
  taskId: z.string().max(64).optional(),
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
    return badRequest("参数不合法：action 必须是 prompt 或 grade");
  }

  const g = gate(request);
  const { action, book, targetWords, sourceZh, userEn, taskId, refresh } = parsed.data;

  if (action === "prompt") {
    const result = await generateTranslationTask(book, targetWords ?? [], {
      refresh: refresh === true,
      blocked: !g.allowed,
    });
    return jsonWithRate(result, g);
  }

  if (!sourceZh || !sourceZh.trim()) return badRequest("批改模式需要 sourceZh（中文原文）");
  if (!userEn || !userEn.trim()) return badRequest("批改模式需要 userEn（你的译文）");

  const result = await gradeTranslation({
    sourceZh,
    userEn,
    targetWords,
    taskId,
    blocked: !g.allowed,
  });
  return jsonWithRate(result, g);
}

export async function GET() {
  return NextResponse.json({
    configured: aiConfigured(),
    breaker: breakerState(),
    bankSize: TRANSLATION_BANK.length,
  });
}
