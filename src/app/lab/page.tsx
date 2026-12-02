"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookMarked,
  Check,
  Loader2,
  Sparkles,
  Volume2,
  RefreshCw,
  Wand2,
  AlertCircle,
} from "lucide-react";
import { useAppStore } from "@/store/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSpeech } from "@/hooks/useSpeech";
import { splitHighlight, cn } from "@/lib/utils";
import { AiFallbackNotice } from "@/components/ai/AiFallbackNotice";
import { TranslateLab } from "@/components/ai/TranslateLab";
import { BankedClozeLab } from "@/components/ai/BankedClozeLab";
import { AnalyzeLab } from "@/components/ai/AnalyzeLab";
import type { AiMeta } from "@/lib/types";

type AiSentence = AiMeta & {
  word: string;
  sentence: string;
  translation: string;
  collocations: string[];
  tip: string;
  secondaryMeaning?: string;
  confusables?: { word: string; meaning: string; diff: string }[];
};

type AiStory = AiMeta & {
  words: string[];
  title: string;
  story: string;
  translation: string;
};

const TABS = [
  ["sentence", "单词造句"],
  ["story", "生词故事"],
  ["translate", "汉译英"],
  ["cloze", "选词填空"],
  ["analyze", "长难句"],
] as const;

type TabKey = (typeof TABS)[number][0];

export default function LabPage() {
  const { progress, wordsByBook, settings } = useAppStore();
  const { speak } = useSpeech(settings.accent);
  const [tab, setTab] = useState<TabKey>("sentence");
  const [configured, setConfigured] = useState<boolean | null>(null);

  const notebookWords = useMemo(
    () =>
      Object.values(progress)
        .filter((p) => p.inNotebook || p.favorite)
        .sort((a, b) => b.wrongCount - a.wrongCount)
        .map((p) => p.word),
    [progress],
  );

  const recentWords = useMemo(
    () =>
      Object.values(progress)
        .filter((p) => p.lastReviewedAt)
        .sort((a, b) => (b.lastReviewedAt ?? 0) - (a.lastReviewedAt ?? 0))
        .slice(0, 20)
        .map((p) => p.word),
    [progress],
  );

  useEffect(() => {
    fetch("/api/ai/sentence", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => setConfigured(Boolean(d.configured)))
      .catch(() => setConfigured(false));
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      <div className="surface-card relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-brand/15 blur-3xl" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Sparkles className="h-4 w-4 text-brand-soft" /> AI 助记实验室
            </h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-500">
              用大模型把薄弱词变成地道例句与微故事：贴合四六级写作难度，附带中文对照与语音朗读。
            </p>
          </div>
          <Badge tone={configured ? "emerald" : "amber"}>
            {configured === null ? "检测中…" : configured ? "AI 已连接" : "内置示例模式"}
          </Badge>
        </div>

        {configured === false && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-[11px] leading-relaxed text-amber-200/90">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              未检测到 <code className="rounded bg-zinc-900 px-1">AI_API_KEY</code>，当前返回内置高质量示例响应（功能完全可用）。配置{" "}
              <code className="rounded bg-zinc-900 px-1">AI_API_KEY</code> /{" "}
              <code className="rounded bg-zinc-900 px-1">AI_BASE_URL</code> /{" "}
              <code className="rounded bg-zinc-900 px-1">AI_MODEL</code> 后自动切换为大模型实时生成。
            </span>
          </div>
        )}

        <div className="mt-4 flex items-center gap-1 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/50 p-1">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={cn(
                "flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-xs transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                tab === key ? "bg-brand/15 text-brand-soft" : "text-zinc-400 hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "sentence" && (
        <SentenceLab notebookWords={notebookWords} allWords={wordsByBook} speak={speak} />
      )}
      {tab === "story" && (
        <StoryLab pool={Array.from(new Set([...notebookWords, ...recentWords]))} speak={speak} />
      )}
      {tab === "translate" && <TranslateLab book={settings.book} targetWords={notebookWords} />}
      {tab === "cloze" && <BankedClozeLab book={settings.book} />}
      {tab === "analyze" && <AnalyzeLab speak={speak} />}
    </div>
  );
}

function SentenceLab({
  notebookWords,
  allWords,
  speak,
}: {
  notebookWords: string[];
  allWords: Record<string, { word: string }[]>;
  speak: (text: string) => void;
}) {
  const [word, setWord] = useState(notebookWords[0] ?? "");
  const [data, setData] = useState<AiSentence | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggestions = useMemo(() => {
    const set = new Set<string>(notebookWords);
    for (const list of Object.values(allWords)) {
      for (const w of list.slice(0, 40)) set.add(w.word);
    }
    return Array.from(set).slice(0, 24);
  }, [notebookWords, allWords]);

  const generate = async (target?: string, refresh = false) => {
    const w = (target ?? word).trim();
    if (!w) {
      setError("请输入要造句的单词");
      return;
    }
    setWord(w);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/sentence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word: w, refresh }),
      });
      const json = (await res.json()) as AiSentence & { error?: string };
      if (!res.ok && !json.sentence) throw new Error(json.error ?? "生成失败");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>单词实时造句</CardTitle>
        <CardDescription>生成地道例句、中文翻译、搭配解析与写作提示。</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            value={word}
            onChange={(e) => setWord(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void generate()}
            placeholder="输入任意单词，如 abandon"
            className="font-mono"
          />
          <Button onClick={() => void generate()} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            生成
          </Button>
        </div>

        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((w) => (
              <button
                key={w}
                onClick={() => void generate(w)}
                className="rounded-full border border-zinc-800 bg-zinc-950/60 px-2.5 py-1 font-mono text-[11px] text-zinc-400 transition-colors hover:border-brand/40 hover:text-brand-soft"
              >
                {w}
              </button>
            ))}
          </div>
        )}

        {error && (
          <p className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-300">{error}</p>
        )}

        {loading && (
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
            <div className="h-3 w-3/4 animate-pulse rounded bg-zinc-800" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-zinc-800" />
          </div>
        )}

        {data && !loading && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950/50 p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm leading-relaxed text-ink">{data.sentence}</p>
                <button
                  onClick={() => speak(data.sentence)}
                  className="shrink-0 rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:text-ink"
                  aria-label="朗读"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-2 border-t border-zinc-800/70 pt-2 text-xs leading-relaxed text-zinc-400">
                {data.translation}
              </p>
            </div>
            {data.collocations.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {data.collocations.map((c) => (
                  <Badge key={c} tone="brand">
                    {c}
                  </Badge>
                ))}
              </div>
            )}
            {data.secondaryMeaning && data.secondaryMeaning.trim().length > 0 && (
              <div className="rounded-xl border border-sky-400/20 bg-sky-400/5 p-3">
                <p className="mb-1 text-[11px] text-sky-300">另一个意思</p>
                <p className="text-xs leading-relaxed text-zinc-400">{data.secondaryMeaning}</p>
              </div>
            )}

            {(data.confusables?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">易混词辨析</p>
                {data.confusables?.map((c) => (
                  <div key={c.word} className="rounded-xl border border-zinc-800 bg-card/50 p-3">
                    <p className="text-xs text-ink">
                      <span className="font-mono font-medium">{c.word}</span>
                      <span className="ml-2 text-zinc-400">{c.meaning}</span>
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{c.diff}</p>
                  </div>
                ))}
              </div>
            )}

            {data.tip && <p className="text-[11px] leading-relaxed text-zinc-400">{data.tip}</p>}

            <AiFallbackNotice meta={data} />

            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void generate(undefined, true)}>
                <RefreshCw className="h-3.5 w-3.5" /> 再生成一句
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function StoryLab({ pool, speak }: { pool: string[]; speak: (text: string) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [data, setData] = useState<AiStory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (word: string) => {
    setSelected((prev) => {
      if (prev.includes(word)) return prev.filter((w) => w !== word);
      if (prev.length >= 10) return prev;
      return [...prev, word];
    });
  };

  const generate = async (refresh = false) => {
    if (selected.length < 5) {
      setError("请至少选择 5 个单词");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/story", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ words: selected, refresh }),
      });
      const json = (await res.json()) as AiStory & { error?: string };
      if (!res.ok && !json.story) throw new Error(json.error ?? "生成失败");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  };

  const parts = data ? splitHighlight(data.story, data.words) : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>生词串联故事</CardTitle>
          <CardDescription>
            从生词本与最近学习的词中勾选 5~10 个，AI 会写一篇约 150 词的英文微故事并高亮目标词。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {pool.length === 0 ? (
            <p className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-6 text-center text-xs text-zinc-500">
              还没有可用的生词。先去学习模式标记几个「不认识」的单词吧。
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {pool.map((word) => {
                const active = selected.includes(word);
                return (
                  <button
                    key={word}
                    onClick={() => toggle(word)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors",
                      active
                        ? "border-brand/50 bg-brand/15 text-brand-soft"
                        : "border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-ink",
                    )}
                  >
                    {active && <Check className="h-3 w-3" />}
                    {word}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-400">
              已选 <span className="font-mono text-ink">{selected.length}</span> / 10（至少 5 个）
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSelected([])} disabled={selected.length === 0}>
                清空
              </Button>
              <Button onClick={() => void generate()} disabled={loading || selected.length < 5}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookMarked className="h-4 w-4" />}
                生成故事
              </Button>
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-300">{error}</p>
          )}
        </CardContent>
      </Card>

      {loading && (
        <Card>
          <CardContent className="space-y-2 pt-5">
            {[100, 95, 90, 85, 70].map((w) => (
              <div key={w} className="h-3 animate-pulse rounded bg-zinc-800" style={{ width: `${w}%` }} />
            ))}
          </CardContent>
        </Card>
      )}

      {data && !loading && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>{data.title}</CardTitle>
              <CardDescription>{data.words.length} 个目标词 · 约 150 词</CardDescription>
            </div>
            <Button size="sm" variant="secondary" onClick={() => speak(data.story)}>
              <Volume2 className="h-3.5 w-3.5" /> 朗读
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm leading-loose text-ink">
              {parts.map((part, i) =>
                part.hit ? (
                  <mark
                    key={i}
                    className="rounded bg-brand/20 px-0.5 text-brand-soft"
                  >
                    {part.text}
                  </mark>
                ) : (
                  <span key={i}>{part.text}</span>
                ),
              )}
            </p>
            {data.translation && (
              <div className="border-t border-zinc-800/70 pt-3">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">中文对照</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">{data.translation}</p>
              </div>
            )}
            <AiFallbackNotice meta={data} />

            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void generate(true)}>
                <RefreshCw className="h-3.5 w-3.5" /> 换一个故事
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
