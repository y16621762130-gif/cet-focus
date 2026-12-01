"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Layers,
  Keyboard,
  ListChecks,
  Search,
  Sparkles,
  Star,
  Trash2,
  NotebookPen,
} from "lucide-react";
import { useAppStore } from "@/store/app";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AiSentenceDrawer } from "@/components/ai/AiSentenceDrawer";
import type { WordEntry, WordProgress } from "@/lib/types";
import { cn } from "@/lib/utils";

type Tab = "all" | "wrong" | "fav";

type Row = { progress: WordProgress; entry: WordEntry };

export default function NotebookPage() {
  const { progress, wordsByBook, toggleFavorite, removeFromNotebook } = useAppStore();
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [minWrong, setMinWrong] = useState("0");
  const [aiWord, setAiWord] = useState<Row | null>(null);

  const rows = useMemo<Row[]>(() => {
    const all: Row[] = [];
    for (const p of Object.values(progress)) {
      if (!p.inNotebook && !p.favorite) continue;
      const list = wordsByBook[p.book] ?? [];
      const entry =
        list.find((w) => w.word.toLowerCase() === p.word.toLowerCase()) ??
        ({
          id: p.id,
          book: p.book,
          word: p.word,
          phoneticUK: "",
          phoneticUS: "",
          pos: "",
          meaning: "（自定义词条，暂无释义）",
          roots: "",
          mnemonic: "",
          exampleEn: "",
          exampleZh: "",
          cloze: { sentence: "", answer: p.word, options: [], explanation: "" },
          order: 0,
        } satisfies WordEntry);
      all.push({ progress: p, entry });
    }
    return all.sort((a, b) => b.progress.wrongCount - a.progress.wrongCount || b.progress.updatedAt - a.progress.updatedAt);
  }, [progress, wordsByBook]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const min = Number(minWrong) || 0;
    return rows.filter((r) => {
      if (tab === "wrong" && r.progress.wrongCount < Math.max(1, min)) return false;
      if (tab === "all" && r.progress.wrongCount < min) return false;
      if (tab === "fav" && !r.progress.favorite) return false;
      if (!q) return true;
      return (
        r.entry.word.toLowerCase().includes(q) || r.entry.meaning.toLowerCase().includes(q)
      );
    });
  }, [rows, tab, query, minWrong]);

  const wrongTotal = rows.filter((r) => r.progress.wrongCount > 0).length;
  const favTotal = rows.filter((r) => r.progress.favorite).length;
  const reviewable = filtered.length > 0 ? filtered.length : rows.length;

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      <section className="surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">生词本 / 错题本</h2>
            <p className="mt-1 text-xs text-zinc-500">
              标记「不认识」、拼写错误或刷题答错的单词会自动收录，按错误次数排序。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="rose">错词 {wrongTotal}</Badge>
            <Badge tone="amber">收藏 {favTotal}</Badge>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Link href="/learn/cards?source=notebook">
            <Button variant="secondary" className="w-full justify-start">
              <Layers className="h-4 w-4 text-brand-soft" /> 卡片专项复习
            </Button>
          </Link>
          <Link href="/learn/spelling?source=notebook">
            <Button variant="secondary" className="w-full justify-start">
              <Keyboard className="h-4 w-4 text-sky-300" /> 拼写专项复习
            </Button>
          </Link>
          <Link href="/learn/quiz?source=notebook">
            <Button variant="secondary" className="w-full justify-start">
              <ListChecks className="h-4 w-4 text-emerald-400" /> 刷题专项复习
            </Button>
          </Link>
        </div>
        <p className="mt-2 text-[11px] text-zinc-600">
          {reviewable > 0
            ? `将以当前筛选结果（${reviewable} 个词）建立复习会话，同样计入 SRS。`
            : "还没有错词，去学习模式里标记几个吧。"}
        </p>
      </section>

      <section className="surface-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/50 p-1">
            {(
              [
                ["all", "全部"],
                ["wrong", "错词"],
                ["fav", "收藏"],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs transition-colors",
                  tab === key ? "bg-brand/15 text-brand-soft" : "text-zinc-400 hover:text-ink",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[160px] flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索单词或释义"
              className="h-9 pl-8 text-xs"
            />
          </div>

          <Select value={minWrong} onChange={(e) => setMinWrong(e.target.value)} className="h-9 text-xs">
            <option value="0">错误次数不限</option>
            <option value="1">错 1 次以上</option>
            <option value="3">错 3 次以上</option>
            <option value="5">错 5 次以上</option>
          </Select>
        </div>

        <div className="mt-3 divide-y divide-zinc-800/70">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <NotebookPen className="h-7 w-7 text-zinc-700" />
              <p className="text-xs text-zinc-500">
                {rows.length === 0
                  ? "生词本还是空的。学习中选「不认识」或答错，单词会自动进来。"
                  : "当前筛选下没有单词"}
              </p>
            </div>
          ) : (
            filtered.map(({ progress: p, entry }) => (
              <div key={p.id} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm text-ink">{entry.word}</span>
                    {entry.phoneticUS && (
                      <span className="font-mono text-[11px] text-zinc-500">{entry.phoneticUS}</span>
                    )}
                    <Badge tone="default">{p.book}</Badge>
                    {p.wrongCount > 0 && <Badge tone="rose">错 {p.wrongCount}</Badge>}
                    {p.favorite && <Badge tone="amber">收藏</Badge>}
                    {p.status === "mastered" && <Badge tone="emerald">已掌握</Badge>}
                  </div>
                  <p className="mt-1 truncate text-xs text-zinc-400">{entry.meaning}</p>
                  {entry.exampleEn && (
                    <p className="mt-0.5 truncate text-[11px] text-zinc-600">{entry.exampleEn}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() => setAiWord({ progress: p, entry })}
                    className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-brand-soft"
                    title="AI 造句"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => void toggleFavorite(entry)}
                    className={cn(
                      "rounded-lg p-2 transition-colors hover:bg-zinc-800",
                      p.favorite ? "text-amber-300" : "text-zinc-500 hover:text-amber-300",
                    )}
                    title="收藏"
                  >
                    <Star className={cn("h-3.5 w-3.5", p.favorite && "fill-amber-300")} />
                  </button>
                  <button
                    onClick={() => void removeFromNotebook(entry)}
                    className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-rose-300"
                    title="移出生词本"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {aiWord && (
        <AiSentenceDrawer
          word={aiWord.entry.word}
          book={aiWord.progress.book}
          open={Boolean(aiWord)}
          onClose={() => setAiWord(null)}
        />
      )}
    </div>
  );
}
