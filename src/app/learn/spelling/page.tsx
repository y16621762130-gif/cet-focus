"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Lightbulb,
  RotateCcw,
  Volume2,
  Keyboard as KeyboardIcon,
} from "lucide-react";
import { useAppStore } from "@/store/app";
import { useStudyQueue } from "@/hooks/useStudyQueue";
import { useStudySession } from "@/hooks/useStudySession";
import { useSpeech } from "@/hooks/useSpeech";
import { useKeySound } from "@/hooks/useKeySound";
import { useHotkeys } from "@/hooks/useHotkeys";
import { ModeTabs, SessionProgress } from "@/components/study/StudyHeader";
import { SessionComplete, SessionEmpty } from "@/components/study/SessionStates";
import { IpaLine } from "@/components/study/WordCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn, humanizeInterval } from "@/lib/utils";

type Phase = "typing" | "wrong" | "success";

export default function SpellingPage() {
  const { ready, settings, progress } = useAppStore();
  const queue = useStudyQueue();
  const session = useStudySession();
  const { speak } = useSpeech(settings.accent);
  const { play } = useKeySound(settings.keySound);

  const [typed, setTyped] = useState("");
  const [phase, setPhase] = useState<Phase>("typing");
  const [hintCount, setHintCount] = useState(0);
  const [shake, setShake] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!ready || !queue.resolved || startedRef.current) return;
    startedRef.current = true;
    session.start(queue.entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, queue.resolved, queue.entries]);

  const current = session.current;
  const word = current?.word.toLowerCase() ?? "";
  const currentProgress = current
    ? progress[`${current.book}:${current.word.toLowerCase()}`] ?? null
    : null;

  useEffect(() => {
    setTyped("");
    setPhase("typing");
    setHintCount(0);
    if (current && settings.autoPronounce) {
      const t = setTimeout(() => speak(current.word, { rate: 0.85 }), 200);
      return () => clearTimeout(t);
    }
  }, [current, settings.autoPronounce, speak]);

  useEffect(() => {
    if (phase === "typing") inputRef.current?.focus();
  }, [phase, current]);

  const letterStates = useMemo(() => {
    return word.split("").map((ch, i) => {
      const typedCh = typed[i];
      if (typedCh === undefined) {
        if (i < hintCount) return "hint" as const;
        if (phase === "wrong") return "wrong-answer" as const;
        return "empty" as const;
      }
      return typedCh === ch ? ("correct" as const) : ("incorrect" as const);
    });
  }, [word, typed, hintCount, phase]);

  const success = useCallback(
    async (usedHint: boolean) => {
      if (!current) return;
      play("success");
      setPhase("success");
      const interval = await session.answer(usedHint ? "hard" : "good", true);
      setFlash(usedHint ? `借助提示 · 下次复习 ${humanizeInterval(interval)}` : `拼写正确 · 下次复习 ${humanizeInterval(interval)}`);
      setTimeout(() => setFlash(null), 1600);
    },
    [current, play, session],
  );

  const fail = useCallback(() => {
    if (!current) return;
    play("error");
    setPhase("wrong");
    setShake((s) => s + 1);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.(phase === "wrong" ? [30, 40, 30] : 60);
    }
  }, [current, play, phase]);

  const submit = useCallback(() => {
    if (!current) return;
    if (typed === word) {
      void success(hintCount > 0);
    } else {
      fail();
    }
  }, [current, typed, word, hintCount, success, fail]);

  const next = useCallback(async () => {
    if (!current) return;
    if (phase === "wrong") {
      await session.answer("again", false);
    }
    setTyped("");
    setPhase("typing");
    setHintCount(0);
    inputRef.current?.focus();
  }, [current, phase, session]);

  const replay = useCallback(() => {
    if (current) speak(current.word, { rate: 0.8 });
  }, [current, speak]);

  useHotkeys(
    {
      tab: () => replay(),
      enter: () => (phase === "wrong" ? void next() : submit()),
      escape: () => current && void next(),
    },
    { allowInInputs: true, enabled: Boolean(current) },
  );

  const handleChange = (value: string) => {
    if (phase !== "typing") return;
    const clean = value.toLowerCase().replace(/[^a-z]/g, "").slice(0, word.length);
    const previousLength = typed.length;
    if (clean.length > previousLength) {
      const added = clean.slice(previousLength);
      const mismatch = added.split("").some((ch, i) => ch !== word[previousLength + i]);
      if (mismatch) {
        play("error");
        if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(35);
        setShake((s) => s + 1);
      } else {
        play("key");
      }
    }
    setTyped(clean);
    if (clean.length === word.length) {
      if (clean === word) void success(hintCount > 0);
      else fail();
    }
  };

  if (!ready) {
    return <div className="mx-auto max-w-2xl px-4 py-8 text-xs text-zinc-500">正在加载本地词库…</div>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      <ModeTabs />

      {session.active && session.total > 0 && (
        <SessionProgress
          index={session.index}
          total={session.total}
          percent={session.progressPct}
          correct={session.stats.correct}
          wrong={session.stats.wrong}
          extra={<span className="hidden sm:inline">按 Tab 重听 · Enter 提交</span>}
        />
      )}

      {flash && (
        <div className="animate-fade-up rounded-xl border border-brand/25 bg-brand/10 px-3 py-2 text-center text-[11px] text-brand-soft">
          {flash}
        </div>
      )}

      {!session.active ? (
        <div className="surface-card h-[400px] animate-pulse" />
      ) : session.finished && session.stats.answered > 0 ? (
        <SessionComplete stats={session.stats} onRestart={() => session.start(queue.entries)} finishedAll={queue.source === "today"} />
      ) : !current ? (
        <SessionEmpty
          title="没有需要拼写的单词"
          description="今日队列已清空。明天再来，或者去错题本挑选单词做拼写专项。"
          primaryHref="/notebook"
          primaryLabel="错题专项复习"
          secondaryHref="/decks"
          secondaryLabel="调整每日计划"
        />
      ) : (
        <div className="space-y-4">
          <div className="surface-card relative overflow-hidden p-6 sm:p-8">
            <div className="flex items-start justify-between">
              <Badge tone="default">{current.pos}</Badge>
              <div className="flex items-center gap-1.5">
                <Badge tone="brand">
                  <KeyboardIcon className="h-3 w-3" /> 听写
                </Badge>
                {currentProgress && currentProgress.wrongCount > 0 && (
                  <Badge tone="rose">错 {currentProgress.wrongCount}</Badge>
                )}
              </div>
            </div>

            <div className="mt-6 text-center">
              <p className="text-xs uppercase tracking-wider text-zinc-500">中文释义</p>
              <p className="mt-2 text-xl font-medium leading-relaxed text-ink sm:text-2xl">
                {current.meaning}
              </p>
              <div className="mt-3">
                <IpaLine
                  entry={current}
                  onSpeak={(which) => speak(current.word, { rate: which === "uk" ? 0.82 : 0.88 })}
                />
              </div>
              <button
                onClick={replay}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950/60 px-3 py-1.5 text-[11px] text-zinc-400 transition-colors hover:text-ink"
              >
                <Volume2 className="h-3.5 w-3.5" /> 重听发音
                <span className="kbd ml-1">Tab</span>
              </button>
            </div>

            <div className={cn("mt-8", shake > 0 && phase === "wrong" && "animate-shake")}>
              <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                {word.split("").map((ch, i) => {
                  const state = letterStates[i];
                  const shown =
                    typed[i] !== undefined
                      ? typed[i]
                      : state === "hint"
                        ? ch
                        : state === "wrong-answer"
                          ? ch
                          : "";
                  return (
                    <div
                      key={`${ch}-${i}`}
                      className={cn(
                        "grid h-12 w-9 place-items-center rounded-xl border font-mono text-lg uppercase transition-colors sm:h-14 sm:w-11 sm:text-xl",
                        state === "empty" && "border-zinc-800 bg-zinc-950/40 text-transparent",
                        state === "hint" && "border-brand/40 bg-brand/10 text-brand-soft",
                        state === "correct" &&
                          "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
                        state === "incorrect" &&
                          "border-rose-500/50 bg-rose-500/10 text-rose-300",
                        state === "wrong-answer" &&
                          "border-rose-500/20 bg-rose-500/5 text-rose-300/60",
                      )}
                    >
                      {shown || "·"}
                    </div>
                  );
                })}
              </div>

              <input
                ref={inputRef}
                value={typed}
                onChange={(e) => handleChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (phase === "wrong") void next();
                    else submit();
                  }
                }}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                inputMode="text"
                aria-label="拼写输入"
                className="mt-4 h-12 w-full rounded-xl border border-zinc-800 bg-zinc-950/60 px-4 text-center font-mono text-lg uppercase tracking-[0.35em] text-ink placeholder:text-zinc-700 focus:border-brand/60 focus:outline-none focus:ring-2 focus:ring-brand/20"
                placeholder="在此输入拼写"
                maxLength={word.length + 4}
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <button
                onClick={() => setHintCount((h) => Math.min(word.length, h + 1))}
                disabled={hintCount >= word.length || phase !== "typing"}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 px-3 py-2 text-xs text-zinc-400 transition-colors hover:text-amber-300 disabled:opacity-40"
              >
                <Lightbulb className="h-3.5 w-3.5" /> 显示提示 ({hintCount}/{word.length})
              </button>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setTyped("");
                    setPhase("typing");
                    inputRef.current?.focus();
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 清空
                </Button>
                <Button size="sm" onClick={() => (phase === "wrong" ? void next() : submit())}>
                  {phase === "wrong" ? "下一题" : "提交"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {phase === "wrong" && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-4 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-center text-xs text-rose-200"
              >
                正确拼写：<span className="font-mono text-sm">{word}</span> ·{" "}
                {current.exampleEn}
                <p className="mt-1 text-[11px] text-rose-200/70">{current.exampleZh}</p>
              </motion.div>
            )}
          </div>

          <p className="px-1 text-center text-[11px] text-zinc-600">
            逐字母输入即实时校验 · 错误会震动并计入错题本 · Enter 提交 / 继续
          </p>
        </div>
      )}
    </div>
  );
}
