"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Layers, Keyboard, ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";

const MODES = [
  { href: "/learn/cards", label: "卡片记忆", short: "卡片", icon: Layers },
  { href: "/learn/spelling", label: "拼写听写", short: "拼写", icon: Keyboard },
  { href: "/learn/quiz", label: "刷题巩固", short: "刷题", icon: ListChecks },
];

export function ModeTabs() {
  const pathname = usePathname();
  return (
    <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-card/70 p-1">
      {MODES.map((m) => {
        const active = pathname.startsWith(m.href);
        const Icon = m.icon;
        return (
          <Link
            key={m.href}
            href={m.href}
            className={cn(
              "focus-ring flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
              active ? "bg-brand/15 text-brand-soft" : "text-zinc-400 hover:bg-zinc-900 hover:text-ink",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{m.label}</span>
            <span className="sm:hidden">{m.short}</span>
          </Link>
        );
      })}
    </div>
  );
}

export function SessionProgress({
  index,
  total,
  percent,
  correct,
  wrong,
  extra,
}: {
  index: number;
  total: number;
  percent: number;
  correct: number;
  wrong: number;
  extra?: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] text-zinc-500">
        <span>
          <span className="font-mono text-ink">{Math.min(index + 1, total)}</span> / {total}
        </span>
        <div className="flex items-center gap-3">
          {extra}
          <span className="text-emerald-400">✓ {correct}</span>
          <span className="text-rose-300">✗ {wrong}</span>
        </div>
      </div>
      <Progress value={percent} />
    </div>
  );
}
