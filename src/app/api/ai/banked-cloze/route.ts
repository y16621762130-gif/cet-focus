import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, breakerState, generateBankedCloze, BANKED_CLOZE_BANK } from "@/lib/ai";
import { badRequest, gate, jsonWithRate } from "../_guard";

export const dynamic = "force-dynamic";
// Generating a full 15×10 paper is the slowest AI call in the app; the model
// itself gets 120 s, so the route must not cut it short.
export const maxDuration = 120;

const schema = z.object({
  book: z.string().max(24).optional(),
  refresh: z.boolean().optional(),
});

export async function POST(request: Request) {
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    // an empty body is fine — every field is optional
    body = {};
  }
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) return badRequest("参数不合法");

  const g = gate(request);
  const result = await generateBankedCloze(parsed.data.book, {
    refresh: parsed.data.refresh === true,
    blocked: !g.allowed,
  });
  return jsonWithRate(result, g);
}

export async function GET() {
  return NextResponse.json({
    configured: aiConfigured(),
    breaker: breakerState(),
    bankSize: BANKED_CLOZE_BANK.length,
  });
}
