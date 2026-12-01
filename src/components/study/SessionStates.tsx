"use client";

import Link from "next/link";
import { CheckCircle2, PartyPopper, RotateCcw, Sparkles, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SessionStats } from "@/hooks/useStudySession";

export function SessionComplete({
  stats,
  onRestart,
  finishedAll,
}: {
  stats: SessionStats;
  onRestart: () => void;
  finishedAll: boolean;
}) {
  const accuracy = stats.answered === 0 ? 0 : Math.round((stats.correct / stats.answered) * 100);
  return (
    <div className="surface-card animate-fade-up p-8 text-center">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-500/10 ring-1 ring-emerald-500/25">
        <PartyPopper className="h-6 w-6 text-emerald-400" />
      </div>
      <h2 className="mt-4 text-lg font-semibold text-ink">
        {finishedAll ? "今日任务全部完成" : "本轮学习完成"}
      </h2>
      <p className="mt-1 text-xs text-zinc-500">
        已复习 {stats.answered} 次 · 正确率 {accuracy}% · 错题 {stats.wrong} 次
      </p>

      <div className="mx-auto mt-6 grid max-w-sm grid-cols-3 gap-2">
        <Metric label="答题" value={stats.answered} tone="text-ink" />
        <Metric label="答对" value={stats.correct} tone="text-emerald-400" />
        <Metric label="答错" value={stats.wrong} tone="text-rose-300" />
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={onRestart} variant="secondary">
          <RotateCcw className="h-4 w-4" /> 再来一轮
        </Button>
        <Link href="/notebook">
          <Button variant="secondary">
            <CheckCircle2 className="h-4 w-4" /> 查看错题本
          </Button>
        </Link>
        <Link href="/lab">
          <Button variant="outline">
            <Sparkles className="h-4 w-4" /> AI 复习
          </Button>
        </Link>
        <Link href="/">
          <Button variant="ghost">
            <Home className="h-4 w-4" /> 回到首页
          </Button>
        </Link>
      </div>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 px-2 py-3">
      <p className={`font-mono text-lg ${tone}`}>{value}</p>
      <p className="text-[10px] text-zinc-500">{label}</p>
    </div>
  );
}

export function SessionEmpty({
  title,
  description,
  primaryHref,
  primaryLabel,
  secondaryHref,
  secondaryLabel,
}: {
  title: string;
  description: string;
  primaryHref: string;
  primaryLabel: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}) {
  return (
    <div className="surface-card animate-fade-up p-10 text-center">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-zinc-900 ring-1 ring-zinc-800">
        <CheckCircle2 className="h-6 w-6 text-zinc-500" />
      </div>
      <h2 className="mt-4 text-base font-semibold text-ink">{title}</h2>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">{description}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Link href={primaryHref}>
          <Button>{primaryLabel}</Button>
        </Link>
        {secondaryHref && secondaryLabel && (
          <Link href={secondaryHref}>
            <Button variant="secondary">{secondaryLabel}</Button>
          </Link>
        )}
      </div>
    </div>
  );
}
