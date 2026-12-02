"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Eye, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AiCacheBadge, AiFallbackNotice } from "./AiFallbackNotice";
import { cn } from "@/lib/utils";
import type { AiMeta } from "@/lib/types";

type BankedWord = { label: string; word: string; pos: string; meaning: string };
type BankedAnswer = {
  index: number;
  label: string;
  word: string;
  posReason: string;
  explanation: string;
};
type BankedPaper = {
  id: string;
  title: string;
  passage: string;
  wordBank: BankedWord[];
  answers: BankedAnswer[];
};

type Segment = { kind: "text"; text: string } | { kind: "blank"; index: number };

export function BankedClozeLab({ book }: { book?: string }) {
  const [paper, setPaper] = useState<BankedPaper | null>(null);
  const [meta, setMeta] = useState<AiMeta | null>(null);
  const [filled, setFilled] = useState<Record<number, string>>({});
  const [active, setActive] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      setFilled({});
      setActive(null);
      setRevealed(false);
      try {
        const res = await fetch("/api/ai/banked-cloze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ book, refresh }),
        });
        const json = (await res.json()) as BankedPaper & { error?: string } & AiMeta;
        if (!res.ok || !json.passage) throw new Error(json.error ?? "出题失败");
        setPaper(json);
        setMeta(json);
      } catch (e) {
        setError(e instanceof Error ? e.message : "出题失败");
      } finally {
        setLoading(false);
      }
    },
    [book],
  );

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const segments = useMemo<Segment[]>(() => {
    if (!paper) return [];
    return paper.passage
      .split(/(\[\d+\])/)
      .filter((part) => part.length > 0)
      .map((part) => {
        const m = part.match(/^\[(\d+)\]$/);
        return m ? { kind: "blank", index: Number(m[1]) } : { kind: "text", text: part };
      });
  }, [paper]);

  const answerOf = useCallback(
    (index: number) => paper?.answers.find((a) => a.index === index),
    [paper],
  );

  const usedLabels = useMemo(() => new Set(Object.values(filled)), [filled]);
  const filledCount = Object.keys(filled).length;

  const pickWord = (label: string) => {
    if (revealed) return;
    // Tapping an already-placed word removes it.
    const existing = Object.entries(filled).find(([, l]) => l === label);
    if (existing) {
      const key = Number(existing[0]);
      setFilled((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setActive(key);
      return;
    }

    const target = active ?? firstEmpty(filled);
    if (target === null) return;
    setFilled((prev) => ({ ...prev, [target]: label }));
    setActive(nextEmpty({ ...filled, [target]: label }));
  };

  const clickBlank = (index: number) => {
    if (revealed) return;
    if (filled[index]) {
      setFilled((prev) => {
        const next = { ...prev };
        delete next[index];
        return next;
      });
    }
    setActive(index);
  };

  const revealAnswers = () => {
    if (!paper) return;
    const correct: Record<number, string> = {};
    for (const a of paper.answers) correct[a.index] = a.label;
    setFilled(correct);
    setRevealed(true);
    setActive(null);
  };

  const score = useMemo(() => {
    if (!paper) return 0;
    return paper.answers.filter((a) => filled[a.index] === a.label).length;
  }, [paper, filled]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>
              选词填空 · {paper ? `${paper.wordBank.length} 选 ${paper.answers.length}` : "15 选 10"}
            </CardTitle>
            <CardDescription>先点空格再点选项；词形已经按语法变形，看词性判断。</CardDescription>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void load(true)} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            换一篇
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <p className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </p>
          )}

          {loading && !paper && (
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
              {[100, 96, 92, 88, 94, 80].map((w) => (
                <div key={w} className="h-3 animate-pulse rounded bg-zinc-800" style={{ width: `${w}%` }} />
              ))}
            </div>
          )}

          {paper && (
            <>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-medium text-ink">{paper.title}</h3>
                <AiCacheBadge meta={meta ?? { mock: false, configured: true }} />
              </div>

              <p className="text-sm leading-loose text-zinc-300">
                {segments.map((seg, i) => {
                  if (seg.kind === "text") return <span key={i}>{seg.text}</span>;
                  const label = filled[seg.index];
                  const answer = answerOf(seg.index);
                  const isRight = revealed && label === answer?.label;
                  const isWrong = revealed && label !== undefined && !isRight;
                  return (
                    <button
                      key={i}
                      onClick={() => clickBlank(seg.index)}
                      aria-label={`第 ${seg.index} 空`}
                      className={cn(
                        "mx-0.5 inline-flex h-6 min-w-[2.2rem] items-center justify-center rounded-md border px-1 align-middle font-mono text-[11px] transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                        !label && "border-dashed border-zinc-700 text-zinc-400 hover:border-brand/50 hover:text-brand-soft",
                        label && !revealed && "border-brand/50 bg-brand/15 text-brand-soft",
                        isRight && "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
                        isWrong && "border-rose-500/50 bg-rose-500/15 text-rose-300",
                        active === seg.index && !revealed && "ring-2 ring-brand/40",
                      )}
                    >
                      {label ?? seg.index}
                    </button>
                  );
                })}
              </p>

              <div className="border-t border-zinc-800/70 pt-3">
                <p className="mb-2 text-[11px] uppercase tracking-wider text-zinc-400">词库 A–O</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {paper.wordBank.map((w) => {
                    const used = usedLabels.has(w.label);
                    return (
                      <button
                        key={w.label}
                        onClick={() => pickWord(w.label)}
                        disabled={revealed}
                        className={cn(
                          "flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-colors",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                          used
                            ? "border-brand/40 bg-brand/10 text-brand-soft"
                            : "border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700",
                          revealed && "opacity-60",
                        )}
                      >
                        <span className="font-mono text-[11px] text-zinc-400">{w.label}</span>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">{w.word}</span>
                        <span className="shrink-0 text-[11px] text-zinc-400">{w.pos}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => setRevealed(true)} disabled={revealed || filledCount < 10}>
                  <Check className="h-4 w-4" /> 提交（{filledCount}/10）
                </Button>
                <Button variant="ghost" size="sm" onClick={revealAnswers} disabled={revealed}>
                  <Eye className="h-3.5 w-3.5" /> 直接看答案
                </Button>
                {revealed && (
                  <span className="font-mono text-xs tabular-nums text-ink">
                    得分 <span className="text-base font-semibold">{score}</span>
                    <span className="text-zinc-400"> / 10</span>
                  </span>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {meta && <AiFallbackNotice meta={meta} />}

      {revealed && paper && (
        <Card>
          <CardHeader>
            <CardTitle>逐题解析</CardTitle>
            <CardDescription>先看词性依据，再看语境理解——考场上按这个顺序判断。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {paper.answers
              .slice()
              .sort((a, b) => a.index - b.index)
              .map((a) => {
                const mine = filled[a.index];
                const right = mine === a.label;
                const option = paper.wordBank.find((w) => w.label === a.label);
                return (
                  <div key={a.index} className="rounded-xl border border-zinc-800 bg-card/50 p-3">
                    <p className="flex flex-wrap items-center gap-2 text-xs text-ink">
                      <span className="font-mono text-[11px] text-zinc-400">[{a.index}]</span>
                      <span className="font-mono">{a.label}. {a.word}</span>
                      <span className="text-zinc-400">{option?.pos}</span>
                      <span className="text-zinc-400">{option?.meaning}</span>
                      {right ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <span className="flex items-center gap-1 text-[11px] text-rose-300">
                          <X className="h-3 w-3" /> 你选了 {mine ?? "空"}
                        </span>
                      )}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                      <span className="text-zinc-300">词性：</span>
                      {a.posReason}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                      <span className="text-zinc-300">语境：</span>
                      {a.explanation}
                    </p>
                  </div>
                );
              })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function firstEmpty(filled: Record<number, string>): number | null {
  for (let i = 1; i <= 10; i++) if (!filled[i]) return i;
  return null;
}

function nextEmpty(filled: Record<number, string>): number | null {
  return firstEmpty(filled);
}
