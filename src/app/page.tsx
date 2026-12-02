"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  ArrowRight,
  Flame,
  Layers,
  Keyboard,
  ListChecks,
  Sparkles,
  Target,
  TrendingUp,
  BookOpen,
  NotebookPen,
} from "lucide-react";
import { useAppStore } from "@/store/app";
import { useTodayQueue } from "@/hooks/useTodayQueue";
import { aggregateProgress, buildHeatmap, computeStreak, todaySummary } from "@/lib/stats";
import { ProgressRing } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { cn, todayKey } from "@/lib/utils";
import { WORD_BOOKS } from "@/lib/types";

export default function DashboardPage() {
  const { settings, progress, logs, words, user } = useAppStore();
  const queue = useTodayQueue();

  const stats = useMemo(() => aggregateProgress(Object.values(progress)), [progress]);
  const streak = useMemo(() => computeStreak(logs), [logs]);
  const today = useMemo(() => todaySummary(logs), [logs]);
  const heat = useMemo(() => buildHeatmap(logs, 30), [logs]);

  const dailyTarget = Math.max(1, settings.dailyNew);
  const todayPct = Math.min(100, ((today.newCount + today.reviewCount) / (dailyTarget + queue.dueCount || 1)) * 100);
  const learnedInBook = words.filter((w) => progress[`${w.book}:${w.word.toLowerCase()}`]).length;

  const weakWords = useMemo(
    () =>
      Object.values(progress)
        .filter((p) => p.inNotebook && p.wrongCount > 0)
        .sort((a, b) => b.wrongCount - a.wrongCount)
        .slice(0, 5),
    [progress],
  );

  const bookName = WORD_BOOKS.find((b) => b.id === settings.book)?.name ?? settings.book;

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-zinc-500">
            {new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })}
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-ink sm:text-2xl">
            {greeting()}，{user?.name ?? "学习者"}
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="brand">{bookName}</Badge>
            <Badge tone="default">每日 {settings.dailyNew} 新词</Badge>
            <Badge tone="default">复习上限 {settings.dailyReview}</Badge>
          </div>
        </div>
        <Link
          href="/decks"
          className="focus-ring inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-card px-3 py-2 text-xs text-muted transition-colors hover:border-zinc-700 hover:text-ink"
        >
          <BookOpen className="h-3.5 w-3.5" /> 切换词书与计划
        </Link>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="surface-card relative overflow-hidden p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand/10 blur-3xl" />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-zinc-500">今日任务</p>
              <p className="mt-1 text-sm text-zinc-400">
                待复习 <span className="font-mono text-ink">{queue.dueCount}</span> · 新词{" "}
                <span className="font-mono text-ink">{queue.freshCount}</span>
              </p>
            </div>
            <Badge tone={queue.total === 0 ? "emerald" : "amber"}>
              {queue.total === 0 ? "今日已清空" : `${queue.total} 张待学`}
            </Badge>
          </div>

          <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row sm:items-center">
            <ProgressRing value={todayPct} size={148} stroke={10}>
              <span className="font-mono text-2xl font-semibold text-ink">
                {Math.round(todayPct)}%
              </span>
              <span className="text-[10px] text-zinc-500">今日进度</span>
            </ProgressRing>

            <div className="grid w-full grid-cols-2 gap-2.5">
              <StatMini label="今日新词" value={`${today.newCount}/${settings.dailyNew}`} tone="text-sky-300" />
              <StatMini label="今日复习" value={today.reviewCount} tone="text-emerald-400" />
              <StatMini label="答对率" value={`${stats.accuracy}%`} tone="text-amber-300" />
              <StatMini label="本词书学过" value={`${learnedInBook}/${words.length}`} tone="text-ink" />
            </div>
          </div>

          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            <StartButton href="/learn/cards" icon={Layers} label="卡片记忆" primary />
            <StartButton href="/learn/spelling" icon={Keyboard} label="拼写听写" />
            <StartButton href="/learn/quiz" icon={ListChecks} label="刷题巩固" />
          </div>
        </div>

        <div className="grid gap-4">
          <div className="surface-card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-wider text-zinc-500">连续打卡</p>
              <Flame className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-2 font-mono text-3xl font-semibold text-ink">
              {streak}
              <span className="ml-1 text-sm font-normal text-zinc-500">天</span>
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {streak === 0 ? "今天学一个词就能点亮打卡" : "保持节奏，别让火苗熄灭"}
            </p>
          </div>
          <div className="surface-card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-wider text-zinc-500">已掌握</p>
              <Target className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-2 font-mono text-3xl font-semibold text-emerald-400">{stats.mastered}</p>
            <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500">
              <span>学习中 {stats.learning}</span>
              <span>复习中 {stats.review}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="surface-card p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-zinc-500">最近 30 天</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">深浅代表当天学习量</p>
            </div>
            <TrendingUp className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-4 flex items-end gap-[3px] overflow-x-auto no-scrollbar pb-1">
            {heat.map((cell) => (
              <div
                key={cell.date}
                className="group relative flex min-w-0 flex-1 flex-col items-center gap-1"
              >
                <div
                  title={`${cell.label} · ${cell.count} 词`}
                  className={cn(
                    "h-6 w-full max-w-4 rounded-[3px] transition-colors sm:h-8",
                    cell.level === 0 && "bg-zinc-800/70",
                    cell.level === 1 && "bg-brand/30",
                    cell.level === 2 && "bg-brand/50",
                    cell.level === 3 && "bg-brand/70",
                    cell.level === 4 && "bg-brand",
                    cell.isToday && "ring-1 ring-brand-soft/70",
                  )}
                />
                {cell.isToday && <span className="text-[9px] text-brand-soft">今</span>}
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between text-[10px] text-zinc-600">
            <span>{heat[0]?.label}</span>
            <div className="flex items-center gap-1">
              <span>少</span>
              {[0, 1, 2, 3, 4].map((l) => (
                <span
                  key={l}
                  className={cn(
                    "h-2.5 w-2.5 rounded-[2px]",
                    l === 0 && "bg-zinc-800/70",
                    l === 1 && "bg-brand/30",
                    l === 2 && "bg-brand/50",
                    l === 3 && "bg-brand/70",
                    l === 4 && "bg-brand",
                  )}
                />
              ))}
              <span>多</span>
            </div>
            <span>今天</span>
          </div>
        </div>

        <div className="surface-card flex flex-col p-5">
          <div className="flex items-center justify-between">
            <p className="whitespace-nowrap text-xs uppercase tracking-wider text-zinc-500">薄弱词</p>
            <Link href="/notebook" className="whitespace-nowrap text-[11px] text-brand-soft hover:underline">
              全部
            </Link>
          </div>
          {weakWords.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
              <NotebookPen className="h-6 w-6 text-zinc-700" />
              <p className="text-xs text-zinc-500">还没有错词，去学几个新词吧</p>
            </div>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {weakWords.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-950/40 px-3 py-2"
                >
                  <span className="font-mono text-sm text-ink">{p.word}</span>
                  <span className="text-[11px] text-rose-300">错 {p.wrongCount} 次</span>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/lab"
            className="focus-ring mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-brand/25 bg-brand/10 px-3 py-2.5 text-xs text-brand-soft transition-colors hover:bg-brand/15"
          >
            <Sparkles className="h-3.5 w-3.5" /> 用 AI 把这些词串成故事
          </Link>
        </div>
      </section>

      <p className="pb-2 text-center text-[11px] text-zinc-600">
        数据保存在本地 IndexedDB · 登录后自动双向同步 ·{" "}
        {logs.some((l) => l.date === todayKey()) ? "今天已记录" : "今天还没有学习记录"}
      </p>
    </div>
  );
}

function StatMini({ label, value, tone }: { label: string; value: string | number; tone: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 px-3 py-2">
      <p className="text-[10px] text-zinc-500">{label}</p>
      <p className={cn("mt-0.5 font-mono text-base", tone)}>{value}</p>
    </div>
  );
}

function StartButton({
  href,
  icon: Icon,
  label,
  primary,
}: {
  href: string;
  icon: typeof Layers;
  label: string;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "focus-ring group flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-3 text-[13px] font-medium transition-colors sm:gap-2 sm:px-3 sm:text-sm",
        primary
          ? "bg-brand text-white hover:bg-brand-soft"
          : "border border-zinc-800 bg-card text-ink hover:border-zinc-700 hover:bg-zinc-900",
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
      <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
    </Link>
  );
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 6) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 14) return "午安";
  if (h < 18) return "下午好";
  return "晚上好";
}
