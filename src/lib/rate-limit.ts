/**
 * In-memory sliding-window rate limiter.
 *
 * Deliberately dependency-free and per-process: the app runs as a single
 * Next.js process behind nginx (see DEPLOY.md), so a process-local Map is
 * enough. If this is ever scaled to several instances, swap the store for
 * Redis — the exported API is intentionally tiny.
 *
 * Oversized requests are NOT rejected. AI endpoints degrade to their offline
 * engine instead, so a burst never blocks a learner mid-session.
 */

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  /** milliseconds until the oldest hit leaves the window */
  retryAfterMs: number;
  limit: number;
};

const DEFAULT_LIMIT = 15;
const DEFAULT_WINDOW_MS = 60_000;
/** Stop the Map from growing without bound on long-lived processes. */
const MAX_TRACKED_KEYS = 5_000;

const buckets = new Map<string, number[]>();

function sweep(now: number, windowMs: number) {
  if (buckets.size <= MAX_TRACKED_KEYS) return;
  for (const [key, hits] of buckets) {
    if (hits.length === 0 || now - (hits[hits.length - 1] ?? 0) > windowMs) buckets.delete(key);
  }
}

/**
 * Record a hit for `key` and report whether it is within the limit.
 * A blocked call does NOT append to the bucket, so a burst of blocked
 * requests cannot extend the penalty window.
 */
export function consume(
  key: string,
  limit: number = DEFAULT_LIMIT,
  windowMs: number = DEFAULT_WINDOW_MS,
  now: number = Date.now(),
): RateLimitResult {
  const safeKey = key || "unknown";
  const hits = buckets.get(safeKey) ?? [];
  const fresh = hits.filter((t) => now - t < windowMs);

  if (fresh.length >= limit) {
    buckets.set(safeKey, fresh);
    const oldest = fresh[fresh.length - limit] ?? fresh[0] ?? now;
    return {
      ok: false,
      remaining: 0,
      retryAfterMs: Math.max(0, windowMs - (now - oldest)),
      limit,
    };
  }

  fresh.push(now);
  buckets.set(safeKey, fresh);
  sweep(now, windowMs);
  return { ok: true, remaining: limit - fresh.length, retryAfterMs: 0, limit };
}

/** Read-only peek, used by tests and by routes that only want to report state. */
export function peek(key: string, limit: number = DEFAULT_LIMIT, windowMs: number = DEFAULT_WINDOW_MS, now: number = Date.now()): RateLimitResult {
  const hits = (buckets.get(key || "unknown") ?? []).filter((t) => now - t < windowMs);
  const remaining = Math.max(0, limit - hits.length);
  const oldest = hits[Math.max(0, hits.length - limit)] ?? hits[0] ?? now;
  return {
    ok: hits.length < limit,
    remaining,
    retryAfterMs: hits.length >= limit ? Math.max(0, windowMs - (now - oldest)) : 0,
    limit,
  };
}

/** Exposed for tests only. */
export function resetRateLimit() {
  buckets.clear();
}

/**
 * Best-effort client identity. Behind nginx the real address arrives in
 * x-forwarded-for (first entry); fall back to x-real-ip, then a shared key so
 * a broken proxy chain still gets *some* limiting rather than none.
 */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export const RATE_LIMIT_MAX = DEFAULT_LIMIT;
export const RATE_LIMIT_WINDOW_MS = DEFAULT_WINDOW_MS;
