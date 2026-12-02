"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, BookOpenCheck, Check, X, Zap } from "lucide-react";
import { useAppStore } from "@/store/app";
import { useStudyQueue } from "@/hooks/useStudyQueue";
import { useStudySession } from "@/hooks/useStudySession";
import { useKeySound } from "@/hooks/useKeySound";
import { useHotkeys } from "@/hooks/useHotkeys";
import { ModeTabs, SessionProgress } from "@/components/study/StudyHeader";
import { SessionComplete, SessionEmpty } from "@/components/study/SessionStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { WordEntry } from "@/lib/types";
import { buildQuestion } from "@/lib/quiz";
import { cn } from "@/lib/utils";

type QuestionType = "meaning" | "cloze";

type Feedback = {
  entry: WordEntry;
  type: QuestionType;
  chosen: string;
  answer: string;
  correct: boolean;
  explanation: string;
  question: string;
};

export default function QuizPage() {
  const { ready, progress, wordsByBook } = useAppStore();
  const queue = useStudyQueue();
  const session = useStudySession();
  const { play } = useKeySound(true);
  const startedRef = useRef(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [answeredCount, setAnsweredCount] = useState(0);

  useEffect(() => {
    if (!ready || !queue.resolved || startedRef.current) return;
    startedRef.current = true;
    session.start(queue.entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, queue.resolved, queue.entries]);

  const current = session.current;

  const question = useMemo(() => {
    if (!current) return null;
    const type: QuestionType =
      current.cloze.options.length === 4 && answeredCount % 2 === 1 ? "cloze" : "meaning";
    const sessionPool = queue.entries.filter((e) => e.word !== current.word);
    const pool =
      sessionPool.length >= 4 ? queue.entries : (wordsByBook[current.book] ?? queue.entries);
    return buildQuestion(current, pool, type);
  }, [current, queue.entries, answeredCount, wordsByBook]);

  const choose = useCallback(
    (option: string) => {
      if (!current || !question || feedback) return;
      const correct = option === question.answer;
      play(correct ? "success" : "error");
      setFeedback({
        entry: current,
        type: question.type,
        chosen: option,
        answer: question.answer,
        correct,
        explanation: question.explanation,
        question: question.prompt,
      });
      setAnsweredCount((c) => c + 1);
      void session.answer(correct ? "good" : "again", correct);
    },
    [current, question, feedback, play, session],
  );

  const next = useCallback(() => {
    if (!feedback) return;
    setFeedback(null);
  }, [feedback]);

  useHotkeys(
    {
      a: () => question && choose(question.options[0]?.key ?? ""),
      b: () => question && choose(question.options[1]?.key ?? ""),
      c: () => question && choose(question.options[2]?.key ?? ""),
      d: () => question && choose(question.options[3]?.key ?? ""),
      "1": () => question && choose(question.options[0]?.key ?? ""),
      "2": () => question && choose(question.options[1]?.key ?? ""),
      "3": () => question && choose(question.options[2]?.key ?? ""),
      "4": () => question && choose(question.options[3]?.key ?? ""),
      enter: next,
      space: next,
    },
    { enabled: Boolean(current) },
  );

  if (!ready) {
    return <div className="mx-auto max-w-2xl px-4 py-8 text-xs text-zinc-500">正在加载本地词库…</div>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      <ModeTabs />

      {session.active && session.total > 0 && (
        <SessionProgress
          index={feedback ? Math.max(0, session.index - 1) : session.index}
          total={session.total}
          percent={session.progressPct}
          correct={session.stats.correct}
          wrong={session.stats.wrong}
          extra={<span className="hidden sm:inline">A/B/C/D 选择</span>}
        />
      )}

      {!session.active ? (
        <div className="surface-card h-[400px] animate-pulse" />
      ) : session.finished && session.stats.answered > 0 && !feedback ? (
        <SessionComplete stats={session.stats} onRestart={() => session.start(queue.entries)} finishedAll={queue.source === "today"} />
      ) : !current ? (
        <SessionEmpty
          title="今天没有待刷的题目"
          description="所有到期词汇都已复习。去错题本发起一次专项刷题，或调高每日复习上限。"
          primaryHref="/notebook"
          primaryLabel="错题专项刷题"
          secondaryHref="/decks"
          secondaryLabel="调整复习上限"
        />
      ) : feedback ? (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface-card p-6"
        >
          <div className="flex items-center justify-between">
            <Badge tone={feedback.correct ? "emerald" : "rose"}>
              {feedback.correct ? (
                <>
                  <Check className="h-3 w-3" /> 回答正确
                </>
              ) : (
                <>
                  <X className="h-3 w-3" /> 回答错误
                </>
              )}
            </Badge>
            <span className="text-[11px] text-zinc-400">
              已加入{feedback.correct ? "复习队列" : "错题本"}
            </span>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-zinc-400">{feedback.question}</p>

          <div className="mt-4 space-y-2">
            {!feedback.correct && (
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200">
                你的选择：{feedback.chosen}
              </div>
            )}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-200">
              正确答案：{feedback.answer}
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950/50 p-4">
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">解析</p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-300">{feedback.explanation}</p>
            <div className="mt-3 border-t border-zinc-800/70 pt-3">
              <p className="text-sm text-ink">{feedback.entry.exampleEn}</p>
              <p className="mt-1 text-xs text-zinc-500">{feedback.entry.exampleZh}</p>
            </div>
          </div>

          <Button className="mt-5 w-full" onClick={next}>
            下一题 <ArrowRight className="h-4 w-4" />
            <span className="kbd ml-1">Enter</span>
          </Button>
        </motion.div>
      ) : question ? (
        <div className="surface-card p-6">
          <div className="flex items-center justify-between">
            <Badge tone={question.type === "cloze" ? "sky" : "brand"}>
              {question.type === "cloze" ? (
                <>
                  <BookOpenCheck className="h-3 w-3" /> 真题语境填空
                </>
              ) : (
                <>
                  <Zap className="h-3 w-3" /> 词义速测
                </>
              )}
            </Badge>
            {current && progress[`${current.book}:${current.word.toLowerCase()}`]?.wrongCount ? (
              <span className="text-[11px] text-rose-300">
                错 {progress[`${current.book}:${current.word.toLowerCase()}`]?.wrongCount} 次
              </span>
            ) : null}
          </div>

          <div className="mt-6">
            {question.type === "cloze" ? (
              <p className="text-base leading-loose text-ink sm:text-lg">{question.prompt}</p>
            ) : (
              <div className="text-center">
                <p className="font-mono text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                  {question.prompt}
                </p>
                <p className="mt-2 text-xs text-zinc-500">{question.hint}</p>
              </div>
            )}
            {question.type === "cloze" && (
              <p className="mt-2 text-[11px] text-zinc-400">{question.hint} · 来自四六级真题风格语料</p>
            )}
          </div>

          <div className="mt-6 grid gap-2">
            {question.options.map((opt, i) => (
              <button
                key={opt.key + i}
                onClick={() => choose(opt.key)}
                className="focus-ring group flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/40 px-4 py-3 text-left transition-colors hover:border-brand/40 hover:bg-brand/5"
              >
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-zinc-700 font-mono text-[11px] text-zinc-400 group-hover:border-brand/40 group-hover:text-brand-soft">
                  {String.fromCharCode(65 + i)}
                </span>
                <span className="flex-1 text-sm text-ink">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <p className="px-1 text-center text-[11px] text-zinc-400">
        答错自动进入错题本并降低 SRS 熟悉度 · 空格/Enter 进入下一题
      </p>
    </div>
  );
}

