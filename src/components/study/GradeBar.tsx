"use client";

import { useMemo } from "react";
import { motion } from "framer-motion";
import { Eye, HelpCircle, ThumbsDown, ThumbsUp } from "lucide-react";
import type { Grade } from "@/lib/srs";
import { previewInterval } from "@/lib/srs";
import type { WordProgress } from "@/lib/types";
import { cn, humanizeInterval } from "@/lib/utils";

export function GradeBar({
  progress,
  onGrade,
  disabled,
}: {
  progress: WordProgress | null;
  onGrade: (grade: Grade) => void;
  disabled?: boolean;
}) {
  const previews = useMemo(() => {
    const state = {
      easeFactor: progress?.easeFactor ?? 2.5,
      interval: progress?.interval ?? 0,
      repetitions: progress?.repetitions ?? 0,
      lapses: progress?.lapses ?? 0,
    };
    return {
      again: previewInterval(state, "again"),
      hard: previewInterval(state, "hard"),
      good: previewInterval(state, "good"),
    };
  }, [progress]);

  const buttons = [
    {
      grade: "again" as Grade,
      label: "不认识",
      key: "1",
      icon: ThumbsDown,
      className:
        "border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15 hover:border-rose-500/50",
      preview: previews.again,
    },
    {
      grade: "hard" as Grade,
      label: "模糊",
      key: "2",
      icon: HelpCircle,
      className:
        "border-amber-400/30 bg-amber-400/10 text-amber-300 hover:bg-amber-400/15 hover:border-amber-400/50",
      preview: previews.hard,
    },
    {
      grade: "good" as Grade,
      label: "认识",
      key: "3",
      icon: ThumbsUp,
      className:
        "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15 hover:border-emerald-500/50",
      preview: previews.good,
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-2.5">
      {buttons.map((b, i) => {
        const Icon = b.icon;
        return (
          <motion.button
            key={b.grade}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
            whileTap={{ scale: 0.97 }}
            disabled={disabled}
            onClick={() => onGrade(b.grade)}
            className={cn(
              "focus-ring flex h-[68px] flex-col items-center justify-center gap-0.5 rounded-2xl border transition-colors disabled:opacity-40 sm:h-[76px]",
              b.className,
            )}
          >
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Icon className="h-4 w-4" />
              {b.label}
            </span>
            <span className="text-[10px] text-zinc-400">
              {humanizeInterval(b.preview)} · {b.key}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

export function RevealButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="focus-ring flex h-14 w-full items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-card text-sm font-medium text-ink transition-colors hover:border-zinc-700 hover:bg-zinc-900"
    >
      <Eye className="h-4 w-4 text-zinc-400" />
      显示答案
      <span className="kbd ml-1">Space</span>
    </button>
  );
}
