"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Check, Loader2, PenLine, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AiCacheBadge, AiFallbackNotice } from "./AiFallbackNotice";
import type { AiMeta } from "@/lib/types";

type TranslationTask = {
  id: string;
  topic: string;
  sourceZh: string;
  keywords: string[];
  passVersion: string;
  highScoreVersion: string;
};

type TranslationGrade = {
  score: number;
  scoreLevel: string;
  usedTargetWords: string[];
  grammarErrors: { original: string; fixed: string; reason: string }[];
  upgradedExpressions: { basic: string; advanced: string; note: string }[];
  passVersion: string;
  highScoreVersion: string;
};

const TOPIC_LABEL: Record<string, string> = {
  culture: "文化",
  tech: "科技",
  society: "社会",
  campus: "校园",
};

export function TranslateLab({ book, targetWords }: { book?: string; targetWords: string[] }) {
  const [task, setTask] = useState<TranslationTask | null>(null);
  const [meta, setMeta] = useState<AiMeta | null>(null);
  const [draft, setDraft] = useState("");
  const [grade, setGrade] = useState<TranslationGrade | null>(null);
  const [loading, setLoading] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTask = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      setGrade(null);
      setDraft("");
      try {
        const res = await fetch("/api/ai/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "prompt", book, targetWords: targetWords.slice(0, 8), refresh }),
        });
        const json = (await res.json()) as { task?: TranslationTask; error?: string } & AiMeta;
        if (!res.ok || !json.task) throw new Error(json.error ?? "出题失败");
        setTask(json.task);
        setMeta(json);
      } catch (e) {
        setError(e instanceof Error ? e.message : "出题失败");
      } finally {
        setLoading(false);
      }
    },
    [book, targetWords],
  );

  useEffect(() => {
    void loadTask();
    // only on mount — a new task per mount is the point
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (!task) return;
    const text = draft.trim();
    if (text.length < 10) {
      setError("译文太短了，至少写一句完整的英文再提交");
      return;
    }
    setGrading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grade",
          sourceZh: task.sourceZh,
          userEn: text,
          taskId: task.id,
          targetWords: task.keywords,
        }),
      });
      const json = (await res.json()) as { grade?: TranslationGrade; error?: string } & AiMeta;
      if (!res.ok || !json.grade) throw new Error(json.error ?? "批改失败");
      setGrade(json.grade);
      setMeta(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "批改失败");
    } finally {
      setGrading(false);
    }
  };

  const wordCount = draft.trim() ? draft.trim().split(/\s+/).length : 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>汉译英 · 15 分制批改</CardTitle>
            <CardDescription>按四六级真题风格出题，逐条指出语法错误与可升级表达。</CardDescription>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void loadTask(true)} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            换一题
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading && !task && (
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
              <div className="h-3 w-4/5 animate-pulse rounded bg-zinc-800" />
              <div className="h-3 w-3/5 animate-pulse rounded bg-zinc-800" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-zinc-800" />
            </div>
          )}

          {task && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950/50 p-4">
              <div className="mb-2 flex items-center gap-2">
                <Badge tone="brand">{TOPIC_LABEL[task.topic] ?? task.topic}</Badge>
                <AiCacheBadge meta={meta ?? { mock: false, configured: true }} />
                <span className="ml-auto font-mono text-[11px] text-zinc-400">
                  {task.sourceZh.replace(/\s/g, "").length} 字
                </span>
              </div>
              <p className="text-sm leading-relaxed text-ink">{task.sourceZh}</p>
              {task.keywords.length > 0 && (
                <p className="mt-3 border-t border-zinc-800/70 pt-2 text-[11px] leading-relaxed text-zinc-400">
                  关键表达：{task.keywords.join(" · ")}
                </p>
              )}
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-end justify-between">
              <span className="text-xs text-zinc-400">你的译文</span>
              <span className="font-mono text-[11px] tabular-nums text-zinc-400">{wordCount} words</span>
            </div>
            <Textarea
              rows={5}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="用英文写下这段中文的译文…"
              className="resize-y leading-relaxed"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2">
            <Button onClick={() => void submit()} disabled={grading || !task || draft.trim().length < 10}>
              {grading ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
              批改
            </Button>
            <span className="text-[11px] text-zinc-400">批改结果会缓存，同一份译文不重复计费</span>
          </div>
        </CardContent>
      </Card>

      {meta && <AiFallbackNotice meta={meta} />}

      {grade && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>批改结果</CardTitle>
              <CardDescription>{grade.scoreLevel}</CardDescription>
            </div>
            <div className="text-right">
              <span className="font-mono text-3xl font-semibold tabular-nums text-ink">{grade.score}</span>
              <span className="font-mono text-sm text-zinc-400">/15</span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-brand transition-[width] duration-300"
                style={{ width: `${Math.min(100, (grade.score / 15) * 100)}%` }}
              />
            </div>

            {grade.usedTargetWords.length > 0 && (
              <div>
                <p className="mb-1.5 text-[11px] uppercase tracking-wider text-zinc-400">已用上关键表达</p>
                <div className="flex flex-wrap gap-1.5">
                  {grade.usedTargetWords.map((w) => (
                    <Badge key={w} tone="emerald">
                      <Check className="mr-1 h-3 w-3" />
                      {w}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {grade.grammarErrors.length > 0 && (
              <div>
                <p className="mb-1.5 flex items-center gap-1 text-[11px] uppercase tracking-wider text-zinc-400">
                  <TriangleAlert className="h-3 w-3" /> 待修正 {grade.grammarErrors.length} 处
                </p>
                <ul className="space-y-2">
                  {grade.grammarErrors.map((g, i) => (
                    <li key={i} className="rounded-xl border border-zinc-800 bg-card/50 p-3">
                      <p className="font-mono text-xs text-rose-300 line-through decoration-rose-500/40">
                        {g.original}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-emerald-300">{g.fixed}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{g.reason}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {grade.upgradedExpressions.length > 0 && (
              <div>
                <p className="mb-1.5 flex items-center gap-1 text-[11px] uppercase tracking-wider text-zinc-400">
                  <ArrowUpRight className="h-3 w-3" /> 可升级表达
                </p>
                <ul className="space-y-2">
                  {grade.upgradedExpressions.map((u, i) => (
                    <li key={i} className="rounded-xl border border-brand/20 bg-brand/5 p-3">
                      <p className="text-xs text-zinc-400">
                        <span className="line-through decoration-zinc-600">{u.basic}</span>
                        <span className="mx-1.5 text-zinc-500">→</span>
                        <span className="text-brand-soft">{u.advanced}</span>
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{u.note}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(grade.passVersion || grade.highScoreVersion) && (
              <details className="group rounded-xl border border-zinc-800 bg-zinc-950/50 p-3">
                <summary className="cursor-pointer list-none text-xs text-zinc-400 group-open:text-ink">
                  参考译文（点开对照）
                </summary>
                <div className="mt-2 space-y-2">
                  {grade.passVersion && (
                    <div>
                      <p className="text-[11px] text-zinc-400">及格版</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">{grade.passVersion}</p>
                    </div>
                  )}
                  {grade.highScoreVersion && (
                    <div>
                      <p className="text-[11px] text-zinc-400">高分版</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">{grade.highScoreVersion}</p>
                    </div>
                  )}
                </div>
              </details>
            )}

            <Button variant="secondary" size="sm" onClick={() => void loadTask(true)} disabled={loading}>
              <RefreshCw className="h-3.5 w-3.5" /> 换一题继续练
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
