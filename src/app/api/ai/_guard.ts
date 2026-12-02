import { NextResponse } from "next/server";
import {
  clientKey,
  consume,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
} from "@/lib/rate-limit";

/**
 * Per-endpoint guard for the AI routes.
 *
 * Note the design choice: an over-limit client is NOT rejected. It receives a
 * fully usable offline result with `fallbackReason: "client_rate_limit"` and a
 * `Retry-After` header. A learner mid-session never hits an error wall.
 */
export type Gate = {
  allowed: boolean;
  retryAfterMs: number;
  remaining: number;
};

export function gate(request: Request): Gate {
  const result = consume(clientKey(request), RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
  return {
    allowed: result.ok,
    retryAfterMs: result.retryAfterMs,
    remaining: result.remaining,
  };
}

export function jsonWithRate(payload: unknown, g: Gate, status = 200) {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(RATE_LIMIT_MAX),
    "X-RateLimit-Remaining": String(g.remaining),
    "X-RateLimit-Window": String(Math.round(RATE_LIMIT_WINDOW_MS / 1000)),
  };
  if (!g.allowed) {
    headers["Retry-After"] = String(Math.max(1, Math.ceil(g.retryAfterMs / 1000)));
  }
  return NextResponse.json(payload, { status, headers });
}

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}
