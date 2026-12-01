import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, jsonError } from "@/lib/auth";
import type { SyncPayload, SyncResponse } from "@/lib/sync-types";
import type { ProgressStatus } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STATUSES: ProgressStatus[] = ["new", "learning", "review", "mastered"];
const MAX_ITEMS = 5000;

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function s(v: unknown, max = 200): string {
  return String(v ?? "").slice(0, max);
}

function clampStatus(v: unknown): ProgressStatus {
  return STATUSES.includes(v as ProgressStatus) ? (v as ProgressStatus) : "new";
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return jsonError("未登录", 401);

  let body: SyncPayload;
  try {
    body = (await request.json()) as SyncPayload;
  } catch {
    return jsonError("请求体不是合法 JSON");
  }

  const progress = Array.isArray(body.progress) ? body.progress.slice(0, MAX_ITEMS) : [];
  const decks = Array.isArray(body.decks) ? body.decks.slice(0, 500) : [];
  const logs = Array.isArray(body.logs) ? body.logs.slice(0, 2000) : [];
  const settings = body.settings && typeof body.settings === "object" ? body.settings : null;

  try {
    let pushed = 0;

    for (const p of progress) {
      if (!p || !p.word) continue;
      const book = s(p.book, 24) || "CET4";
      const word = s(p.word, 64);
      const updatedAt = num(p.updatedAt, Date.now());
      const data = {
        easeFactor: Math.min(5, Math.max(1.3, num(p.easeFactor, 2.5))),
        interval: Math.max(0, Math.min(3650, num(p.interval, 0))),
        repetitions: Math.max(0, Math.min(1000, num(p.repetitions, 0))),
        nextReviewAt: new Date(num(p.nextReviewAt, Date.now())),
        status: clampStatus(p.status),
        lapses: Math.max(0, num(p.lapses, 0)),
        favorite: Boolean(p.favorite),
        inNotebook: Boolean(p.inNotebook),
        correctCount: Math.max(0, num(p.correctCount, 0)),
        wrongCount: Math.max(0, num(p.wrongCount, 0)),
        lastReviewedAt: p.lastReviewedAt ? new Date(num(p.lastReviewedAt, 0)) : null,
        updatedAt: new Date(updatedAt),
      };

      const existing = await prisma.userWordProgress.findUnique({
        where: { userId_book_word: { userId: user.id, book, word } },
        select: { updatedAt: true },
      });

      if (existing && existing.updatedAt.getTime() >= updatedAt) continue;

      await prisma.userWordProgress.upsert({
        where: { userId_book_word: { userId: user.id, book, word } },
        create: { userId: user.id, book, word, ...data },
        update: data,
      });
      pushed++;
    }

    for (const d of decks) {
      if (!d || !d.id) continue;
      const updatedAt = num(d.updatedAt, Date.now());
      const existing = await prisma.customDeck.findFirst({
        where: { id: s(d.id, 80), userId: user.id },
        select: { updatedAt: true },
      });
      if (existing && existing.updatedAt.getTime() >= updatedAt) continue;
      const wordsJson = JSON.stringify(Array.isArray(d.words) ? d.words.slice(0, 5000) : []);
      await prisma.customDeck.upsert({
        where: { id: s(d.id, 80) },
        create: {
          id: s(d.id, 80),
          userId: user.id,
          name: s(d.name, 80) || "我的词书",
          words: wordsJson,
          createdAt: new Date(num(d.createdAt, Date.now())),
          updatedAt: new Date(updatedAt),
        },
        update: { name: s(d.name, 80) || "我的词书", words: wordsJson, updatedAt: new Date(updatedAt) },
      });
      pushed++;
    }

    for (const l of logs) {
      if (!l || !l.date) continue;
      const date = s(l.date, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const updatedAt = num(l.updatedAt, Date.now());
      const existing = await prisma.studyLog.findUnique({
        where: { userId_date: { userId: user.id, date } },
        select: { updatedAt: true },
      });
      if (existing && existing.updatedAt.getTime() >= updatedAt) continue;
      const data = {
        newCount: Math.max(0, num(l.newCount, 0)),
        reviewCount: Math.max(0, num(l.reviewCount, 0)),
        correct: Math.max(0, num(l.correct, 0)),
        wrong: Math.max(0, num(l.wrong, 0)),
      };
      await prisma.studyLog.upsert({
        where: { userId_date: { userId: user.id, date } },
        create: { userId: user.id, date, ...data, updatedAt: new Date(updatedAt) },
        update: { ...data, updatedAt: new Date(updatedAt) },
      });
      pushed++;
    }

    if (settings && num(settings.updatedAt, 0) > 0) {
      const updatedAt = num(settings.updatedAt, Date.now());
      const existing = await prisma.userSettings.findUnique({
        where: { userId: user.id },
        select: { updatedAt: true },
      });
      if (!existing || existing.updatedAt.getTime() < updatedAt) {
        const payload = JSON.stringify(settings);
        await prisma.userSettings.upsert({
          where: { userId: user.id },
          create: { userId: user.id, data: payload, updatedAt: new Date(updatedAt) },
          update: { data: payload, updatedAt: new Date(updatedAt) },
        });
        pushed++;
      }
    }

    const [serverProgress, serverDecks, serverLogs, serverSettings] = await Promise.all([
      prisma.userWordProgress.findMany({ where: { userId: user.id } }),
      prisma.customDeck.findMany({ where: { userId: user.id } }),
      prisma.studyLog.findMany({ where: { userId: user.id } }),
      prisma.userSettings.findUnique({ where: { userId: user.id } }),
    ]);

    let parsedSettings: SyncPayload["settings"] = null;
    if (serverSettings) {
      try {
        parsedSettings = JSON.parse(serverSettings.data) as SyncPayload["settings"];
      } catch {
        parsedSettings = null;
      }
    }

    const response: SyncResponse = {
      progress: serverProgress.map((p) => ({
        id: `${p.book}:${p.word.toLowerCase()}`,
        book: p.book,
        word: p.word,
        easeFactor: p.easeFactor,
        interval: p.interval,
        repetitions: p.repetitions,
        nextReviewAt: p.nextReviewAt.getTime(),
        status: p.status as ProgressStatus,
        lapses: p.lapses,
        favorite: p.favorite,
        inNotebook: p.inNotebook,
        correctCount: p.correctCount,
        wrongCount: p.wrongCount,
        lastReviewedAt: p.lastReviewedAt ? p.lastReviewedAt.getTime() : null,
        updatedAt: p.updatedAt.getTime(),
      })),
      decks: serverDecks.map((d) => {
        let words: SyncResponse["decks"][number]["words"] = [];
        try {
          words = JSON.parse(d.words) as typeof words;
        } catch {
          words = [];
        }
        return {
          id: d.id,
          name: d.name,
          words,
          createdAt: d.createdAt.getTime(),
          updatedAt: d.updatedAt.getTime(),
        };
      }),
      logs: serverLogs.map((l) => ({
        id: l.date,
        date: l.date,
        newCount: l.newCount,
        reviewCount: l.reviewCount,
        correct: l.correct,
        wrong: l.wrong,
        updatedAt: l.updatedAt.getTime(),
      })),
      settings: parsedSettings,
      serverTime: Date.now(),
      stats: { pushed, pulled: serverProgress.length },
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error("[/api/sync]", error);
    return jsonError("同步失败，请稍后重试", 500);
  }
}
