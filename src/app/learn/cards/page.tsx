"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Sparkles, Star, TimerReset } from "lucide-react";
import { useAppStore } from "@/store/app";
import { useStudyQueue } from "@/hooks/useStudyQueue";
import { useStudySession } from "@/hooks/useStudySession";
import { useSpeech } from "@/hooks/useSpeech";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useKeySound } from "@/hooks/useKeySound";
import { SessionProgress, ModeTabs } from "@/components/study/StudyHeader";
import { WordCard } from "@/components/study/WordCard";
import { GradeBar, RevealButton } from "@/components/study/GradeBar";
import { SessionComplete, SessionEmpty } from "@/components/study/SessionStates";
import { AiSentenceDrawer } from "@/components/ai/AiSentenceDrawer";
import { Badge } from "@/components/ui/badge";
import type { Grade } from "@/lib/srs";
import { humanizeInterval } from "@/lib/utils";

export default function CardsPage() {
  const { ready, settings, progress, toggleFavorite } = useAppStore();
  const queue = useStudyQueue();
  const session = useStudySession();
  const { speak } = useSpeech(settings.accent);
  const { play } = useKeySound(settings.keySound);

  const [revealed, setRevealed] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!ready || !queue.resolved || startedRef.current) return;
    if (queue.entries.length === 0 && queue.total === 0 && queue.dueCount === 0) {
      // Everything is done for today — still freeze an empty session.
      startedRef.current = true;
      session.start([]);
      return;
    }
    startedRef.current = true;
    session.start(queue.entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, queue.resolved, queue.entries]);

  const current = session.current;
  const currentProgress = current ? progress[`${current.book}:${current.word.toLowerCase()}`] ?? null : null;

  useEffect(() => {
    setRevealed(false);
    if (current && settings.autoPronounce) {
      const t = setTimeout(() => speak(current.word), 180);
      return () => clearTimeout(t);
    }
  }, [current, settings.autoPronounce, speak]);

  const doSpeak = useCallback(
    (which: "uk" | "us" = "us") => {
      if (!current) return;
      speak(current.word, { rate: which === "uk" ? 0.86 : 0.92 });
    },
    [current, speak],
  );

  const reveal = useCallback(() => {
    setRevealed((r) => {
      if (!r) play("flip");
      return !r;
    });
  }, [play]);

  const grade = useCallback(
    async (g: Grade) => {
      if (!current) return;
      play(g === "again" ? "error" : "success");
      const interval = await session.answer(g, g !== "again");
      setFlash(g === "again" ? "已重新加入本轮队列" : `下次复习：${humanizeInterval(interval)}`);
      setRevealed(false);
      setTimeout(() => setFlash(null), 1800);
    },
    [current, play, session],
  );

  useHotkeys(
    {
      "1": () => revealed && void grade("again"),
      "2": () => revealed && void grade("hard"),
      "3": () => revealed && void grade("good"),
      space: () => reveal(),
      tab: () => doSpeak(),
      enter: () => (revealed ? void grade("good") : reveal()),
      f: () => current && void toggleFavorite(current),
      s: () => current && doSpeak(),
    },
    { enabled: Boolean(current) && !aiOpen },
  );

  if (!ready) {
    return <div className="mx-auto max-w-2xl px-4 py-8 text-xs text-zinc-500">正在加载本地词库…</div>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <ModeTabs />
        </div>
        <Badge tone="default" className="hidden sm:inline-flex">
          <TimerReset className="h-3 w-3" /> SM-2
        </Badge>
      </div>

      {session.active && session.total > 0 && (
        <SessionProgress
          index={session.index}
          total={session.total}
          percent={session.progressPct}
          correct={session.stats.correct}
          wrong={session.stats.wrong}
          extra={<span className="hidden sm:inline">待复习 {queue.dueCount} · 新词 {queue.freshCount}</span>}
        />
      )}

      {flash && (
        <div className="animate-fade-up rounded-xl border border-brand/25 bg-brand/10 px-3 py-2 text-center text-[11px] text-brand-soft">
          {flash}
        </div>
      )}

      {!session.active ? (
        <div className="surface-card h-[420px] animate-pulse" />
      ) : session.finished && session.stats.answered > 0 ? (
        <SessionComplete stats={session.stats} onRestart={() => session.start(queue.entries)} finishedAll={queue.source === "today"} />
      ) : !current ? (
        <SessionEmpty
          title="今天没有待学的单词了"
          description="所有到期复习都已完成，今日新词也已学完。可以去错题本巩固薄弱词，或调高每日新词量。"
          primaryHref="/notebook"
          primaryLabel="去错题本巩固"
          secondaryHref="/decks"
          secondaryLabel="调整每日计划"
        />
      ) : (
        <>
          <WordCard
            entry={current}
            progress={currentProgress}
            revealed={revealed}
            onFlip={reveal}
            onSpeak={doSpeak}
            onAi={() => setAiOpen(true)}
            onFavorite={() => {
              void toggleFavorite(current);
              toast.success(currentProgress?.favorite ? "已取消收藏" : "已收藏到生词本");
            }}
          />

          {revealed ? (
            <GradeBar progress={currentProgress} onGrade={(g) => void grade(g)} />
          ) : (
            <RevealButton onClick={reveal} />
          )}

          <div className="flex items-center justify-between px-1 text-[11px] text-zinc-600">
            <span className="flex items-center gap-1">
              <Star className="h-3 w-3" /> 快捷键 1/2/3 评分 · 空格翻转 · Tab 重听
            </span>
            <button
              onClick={() => setAiOpen(true)}
              className="flex items-center gap-1 text-brand-soft/80 transition-colors hover:text-brand-soft"
            >
              <Sparkles className="h-3 w-3" /> AI 造句
            </button>
          </div>
        </>
      )}

      {current && (
        <AiSentenceDrawer
          word={current.word}
          book={current.book}
          open={aiOpen}
          onClose={() => setAiOpen(false)}
        />
      )}
    </div>
  );
}
