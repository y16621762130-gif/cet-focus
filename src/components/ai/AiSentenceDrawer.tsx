"use client";

import { useCallback, useEffect, useState } from "react";
import { GitCompareArrows, Info, Layers, Loader2, RefreshCw, Volume2 } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useSpeech } from "@/hooks/useSpeech";
import { useAppStore } from "@/store/app";
import { AiCacheBadge, AiFallbackNotice } from "./AiFallbackNotice";
import type { AiMeta } from "@/lib/types";

type Confusable = { word: string; meaning: string; diff: string };

type AiSentence = AiMeta & {
  word: string;
  sentence: string;
  translation: string;
  collocations: string[];
  tip: string;
  secondaryMeaning?: string;
  confusables?: Confusable[];
};

export function AiSentenceDrawer({
  word,
  book,
  open,
  onClose,
}: {
  word: string;
  book?: string;
  open: boolean;
  onClose: () => void;
}) {
  const accent = useAppStore((s) => s.settings.accent);
  const { speak } = useSpeech(accent);
  const [data, setData] = useState<AiSentence | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      if (!word) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/ai/sentence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ word, book, refresh }),
        });
        const json = (await res.json()) as AiSentence & { error?: string };
        if (!res.ok && !json.sentence) throw new Error(json.error ?? "生成失败");
        setData(json);
      } catch (e) {
        setError(e instanceof Error ? e.message : "生成失败");
      } finally {
        setLoading(false);
      }
    },
    [word, book],
  );

  useEffect(() => {
    if (open && word) void load();
  }, [open, word, load]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`AI 助记 · ${word}`}
      description="贴合四六级写作与阅读难度的地道例句"
      side="right"
    >
      <div className="space-y-4">
        {loading && (
          <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-card/60 p-4 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-brand-soft" />
            正在生成例句与搭配解析…
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-4 text-xs text-rose-300">
            {error}
            <button onClick={() => void load()} className="ml-2 underline">
              重试
            </button>
          </div>
        )}

        {data && !loading && (
          <>
            <div className="rounded-2xl border border-zinc-800 bg-card/70 p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[15px] leading-relaxed text-ink">{data.sentence}</p>
                <button
                  onClick={() => speak(data.sentence)}
                  className="shrink-0 rounded-lg border border-zinc-800 p-2 text-zinc-400 transition-colors hover:text-ink"
                  aria-label="朗读例句"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-3 border-t border-zinc-800/70 pt-3 text-xs leading-relaxed text-zinc-400">
                {data.translation}
              </p>
              <div className="mt-2 flex justify-end">
                <AiCacheBadge meta={data} />
              </div>
            </div>

            {(data.collocations?.length ?? 0) > 0 && (
              <div>
                <p className="mb-2 text-[11px] uppercase tracking-wider text-zinc-400">高频搭配</p>
                <div className="flex flex-wrap gap-2">
                  {data.collocations?.map((c) => (
                    <Badge key={c} tone="brand">
                      {c}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {data.secondaryMeaning && data.secondaryMeaning.trim().length > 0 && (
              <div className="rounded-xl border border-sky-400/20 bg-sky-400/5 p-3">
                <p className="mb-1 flex items-center gap-1 text-[11px] text-sky-300">
                  <Layers className="h-3 w-3" /> 另一个意思
                </p>
                <p className="text-xs leading-relaxed text-zinc-400">{data.secondaryMeaning}</p>
              </div>
            )}

            {data.confusables && data.confusables.length > 0 && (
              <div>
                <p className="mb-2 flex items-center gap-1 text-[11px] uppercase tracking-wider text-zinc-400">
                  <GitCompareArrows className="h-3 w-3" /> 易混词辨析
                </p>
                <div className="space-y-2">
                  {data.confusables.map((c) => (
                    <div
                      key={c.word}
                      className="rounded-xl border border-zinc-800 bg-card/50 p-3"
                    >
                      <p className="text-xs text-ink">
                        <span className="font-medium">{c.word}</span>
                        <span className="ml-2 text-zinc-400">{c.meaning}</span>
                        <span className="ml-2 text-[11px] text-zinc-400">vs {word}</span>
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{c.diff}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.tip && (
              <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3">
                <p className="mb-1 flex items-center gap-1 text-[11px] text-amber-300">
                  <Info className="h-3 w-3" /> 写作提示
                </p>
                <p className="text-xs leading-relaxed text-zinc-400">{data.tip}</p>
              </div>
            )}

            <AiFallbackNotice meta={data} />

            <Button variant="secondary" className="w-full" onClick={() => void load(true)}>
              <RefreshCw className="h-4 w-4" /> 换一个例句
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}
