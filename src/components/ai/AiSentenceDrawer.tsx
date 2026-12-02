"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Sparkles, Volume2, Info } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useSpeech } from "@/hooks/useSpeech";
import { useAppStore } from "@/store/app";

type AiSentence = {
  word: string;
  sentence: string;
  translation: string;
  collocations: string[];
  tip: string;
  mock: boolean;
  configured?: boolean;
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

  const load = useCallback(async (fresh = false) => {
    if (!word) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/sentence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word, book, fresh }),
      });
      const json = (await res.json()) as AiSentence & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "生成失败");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  }, [word, book]);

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
            </div>

            {data.collocations.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] uppercase tracking-wider text-zinc-400">高频搭配</p>
                <div className="flex flex-wrap gap-2">
                  {data.collocations.map((c) => (
                    <Badge key={c} tone="brand">
                      {c}
                    </Badge>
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

            {data.mock && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-[11px] leading-relaxed text-zinc-400">
                <p className="flex items-center gap-1 text-zinc-400">
                  <Sparkles className="h-3 w-3" /> 当前为内置示例内容
                </p>
                <p className="mt-1">
                  配置 <code className="rounded bg-zinc-900 px-1 text-zinc-300">AI_API_KEY</code>、
                  <code className="rounded bg-zinc-900 px-1 text-zinc-300">AI_BASE_URL</code>、
                  <code className="rounded bg-zinc-900 px-1 text-zinc-300">AI_MODEL</code>{" "}
                  后即可获得大模型实时生成的例句与解析（兼容 OpenAI / DeepSeek / Claude 等接口）。
                </p>
              </div>
            )}

            <Button variant="secondary" className="w-full" onClick={() => void load(true)}>
              <RefreshCw className="h-4 w-4" /> 换一个例句
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}
