"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Star, Sparkles, Volume2, ChevronsUpDown } from "lucide-react";
import type { WordEntry, WordProgress } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

export function IpaLine({
  entry,
  onSpeak,
}: {
  entry: WordEntry;
  onSpeak: (accent: "uk" | "us") => void;
}) {
  if (!entry.phoneticUK && !entry.phoneticUS) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-500">
      <button
        onClick={() => onSpeak("uk")}
        className="group inline-flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors hover:bg-zinc-900 hover:text-ink"
        title="播放英音"
      >
        <span className="text-[10px] uppercase text-zinc-400">UK</span>
        <span className="font-mono">{entry.phoneticUK}</span>
        <Volume2 className="h-3 w-3 opacity-40 group-hover:opacity-100" />
      </button>
      <span className="h-3 w-px bg-zinc-800" />
      <button
        onClick={() => onSpeak("us")}
        className="group inline-flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors hover:bg-zinc-900 hover:text-ink"
        title="播放美音"
      >
        <span className="text-[10px] uppercase text-zinc-400">US</span>
        <span className="font-mono">{entry.phoneticUS}</span>
        <Volume2 className="h-3 w-3 opacity-40 group-hover:opacity-100" />
      </button>
    </div>
  );
}

export function WordCard({
  entry,
  progress,
  revealed,
  onFlip,
  onSpeak,
  onAi,
  onFavorite,
}: {
  entry: WordEntry;
  progress: WordProgress | null;
  revealed: boolean;
  onFlip: () => void;
  onSpeak: (accent: "uk" | "us") => void;
  onAi: () => void;
  onFavorite: () => void;
}) {
  return (
    <div
      onClick={onFlip}
      className="surface-card relative flex min-h-[340px] cursor-pointer select-none flex-col overflow-hidden p-6 sm:min-h-[420px] sm:p-9"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/40 to-transparent" />
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          {entry.pos && <Badge tone="default">{entry.pos}</Badge>}
          {progress?.status === "mastered" && <Badge tone="emerald">已掌握</Badge>}
          {progress && progress.lapses > 0 && <Badge tone="rose">错 {progress.wrongCount}</Badge>}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onAi();
            }}
            className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-brand-soft"
            aria-label="AI 造句"
            title="AI 造句"
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onFavorite();
            }}
            className={cn(
              "rounded-lg p-2 transition-colors hover:bg-zinc-800",
              progress?.favorite ? "text-amber-300" : "text-zinc-500 hover:text-amber-300",
            )}
            aria-label="收藏"
            title="收藏到生词本"
          >
            <Star className={cn("h-4 w-4", progress?.favorite && "fill-amber-300")} />
          </button>
        </div>
      </div>

      {/* Before the reveal the card is mostly empty, so the headword centres in
          the space that is left; once the meaning is out the block flows again. */}
      <div
        className={cn(
          "flex flex-col items-center text-center",
          revealed ? "mt-6 sm:mt-10" : "flex-1 justify-center",
        )}
      >
        <h2 className="break-all font-semibold tracking-tight text-ink [font-size:clamp(2rem,7vw,3.25rem)]">
          {entry.word}
        </h2>
        <div className="mt-3">
          <IpaLine entry={entry} onSpeak={onSpeak} />
        </div>
      </div>

      <AnimatePresence initial={false} mode="wait">
        {!revealed ? (
          <motion.div
            key="hint"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="mt-10 flex flex-col items-center gap-2"
          >
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950/60 px-3 py-1.5 text-[11px] text-zinc-400">
              <ChevronsUpDown className="h-3 w-3" />
              点击卡片或按空格展开释义
            </span>
          </motion.div>
        ) : (
          <motion.div
            key="back"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="mt-7 space-y-4 text-left"
          >
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-400">释义</p>
              <p className="mt-1 text-lg font-medium leading-relaxed text-ink">{entry.meaning}</p>
            </div>

            {(entry.roots || entry.mnemonic) && (
              <div className="grid gap-3 sm:grid-cols-2">
                {entry.roots && (
                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-zinc-400">词根词缀</p>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">{entry.roots}</p>
                  </div>
                )}
                {entry.mnemonic && (
                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/40 p-3">
                    <p className="text-[11px] uppercase tracking-wider text-zinc-400">记忆法</p>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">{entry.mnemonic}</p>
                  </div>
                )}
              </div>
            )}

            {entry.exampleEn && (
              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/40 p-3">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">双语例句</p>
                <p className="mt-1 text-sm leading-relaxed text-ink">{entry.exampleEn}</p>
                {entry.exampleZh && (
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500">{entry.exampleZh}</p>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
