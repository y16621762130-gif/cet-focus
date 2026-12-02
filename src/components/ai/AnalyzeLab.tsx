"use client";

import { useState } from "react";
import { BookOpen, Loader2, ScanText, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AiCacheBadge, AiFallbackNotice } from "./AiFallbackNotice";
import type { AiMeta } from "@/lib/types";

type Analysis = {
  sentence: string;
  mainClause: string;
  translation: string;
  literalTranslation: string;
  clauses: { text: string; role: string; explanation: string }[];
  keyVocab: { word: string; pos: string; meaning: string; examNote: string }[];
};

const SAMPLES = [
  "Although the technology is expensive, many schools have adopted it because it saves teachers time.",
  "Libraries that once served as silent reading rooms are being transformed into flexible spaces where students collaborate, record podcasts, or simply rest.",
  "What makes the reform controversial is not the money it costs but the values it silently endorses.",
];

export function AnalyzeLab({ speak }: { speak: (text: string) => void }) {
  const [sentence, setSentence] = useState(SAMPLES[0]!);
  const [data, setData] = useState<(Analysis & AiMeta) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyze = async () => {
    const text = sentence.trim();
    if (text.length < 8) {
      setError("至少输入一个完整的英文句子");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/analyze-sentence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentence: text }),
      });
      const json = (await res.json()) as Analysis & AiMeta & { error?: string };
      if (!res.ok && !json.clauses) throw new Error(json.error ?? "拆解失败");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "拆解失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>长难句精读</CardTitle>
          <CardDescription>切分主句与从句、给出语法角色，再挑出值得记的词。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            rows={4}
            value={sentence}
            onChange={(e) => setSentence(e.target.value)}
            placeholder="粘贴一个读不懂的英文长句…"
            className="resize-y leading-relaxed"
          />

          <div className="flex flex-wrap gap-1.5">
            {SAMPLES.map((s, i) => (
              <button
                key={s}
                onClick={() => {
                  setSentence(s);
                  setData(null);
                }}
                className="rounded-full border border-zinc-800 bg-zinc-950/60 px-2.5 py-1 text-[11px] text-zinc-400 transition-colors hover:border-brand/40 hover:text-brand-soft"
              >
                示例句 {i + 1}
              </button>
            ))}
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </p>
          )}

          <Button onClick={() => void analyze()} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanText className="h-4 w-4" />}
            拆解
          </Button>
        </CardContent>
      </Card>

      {loading && (
        <Card>
          <CardContent className="space-y-2 pt-5">
            {[90, 100, 80, 95].map((w) => (
              <div key={w} className="h-3 animate-pulse rounded bg-zinc-800" style={{ width: `${w}%` }} />
            ))}
          </CardContent>
        </Card>
      )}

      {data && !loading && (
        <>
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>句子结构</CardTitle>
                <CardDescription className="break-words">{data.sentence}</CardDescription>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <AiCacheBadge meta={data} />
                <Button size="sm" variant="secondary" onClick={() => speak(data.sentence)}>
                  <Volume2 className="h-3.5 w-3.5" /> 朗读
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl border border-brand/20 bg-brand/5 p-3">
                <p className="mb-1 text-[11px] uppercase tracking-wider text-brand-soft">主干</p>
                <p className="text-sm leading-relaxed text-ink">{data.mainClause}</p>
              </div>

              {data.translation ? (
                <div>
                  <p className="mb-1 text-[11px] uppercase tracking-wider text-zinc-400">整句译文</p>
                  <p className="text-sm leading-relaxed text-zinc-300">{data.translation}</p>
                </div>
              ) : (
                <p className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-[11px] leading-relaxed text-amber-200/90">
                  当前为本地结构拆解，未调用模型，因此不提供整句译文——避免给出不可靠的机器直译。配置 AI Key 后可获得完整译文。
                </p>
              )}

              {data.literalTranslation && (
                <div>
                  <p className="mb-1 text-[11px] uppercase tracking-wider text-zinc-400">逐词直译</p>
                  <p className="text-xs leading-loose text-zinc-400">{data.literalTranslation}</p>
                </div>
              )}

              <div>
                <p className="mb-2 text-[11px] uppercase tracking-wider text-zinc-400">成分切分</p>
                <ul className="space-y-2">
                  {data.clauses.map((c, i) => (
                    <li key={i} className="rounded-xl border border-zinc-800 bg-card/50 p-3">
                      <p className="text-xs leading-relaxed text-ink">{c.text}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-2">
                        <Badge>{c.role}</Badge>
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{c.explanation}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>

          <AiFallbackNotice meta={data} />

          {data.keyVocab.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-brand-soft" /> 值得记的词
                </CardTitle>
                <CardDescription>按难度排序，先记最长的那个。</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.keyVocab.map((v) => (
                  <div key={v.word} className="rounded-xl border border-zinc-800 bg-card/50 p-3">
                    <p className="flex flex-wrap items-center gap-2 text-xs text-ink">
                      <span className="font-mono">{v.word}</span>
                      <span className="font-mono text-[11px] text-zinc-400">{v.pos}</span>
                      <span className="text-zinc-400">{v.meaning}</span>
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{v.examNote}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
