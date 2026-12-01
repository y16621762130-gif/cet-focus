"use client";

import { useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Check,
  Cloud,
  Download,
  LogOut,
  Trash2,
  Sparkles,
  Users,
  CalendarRange,
} from "lucide-react";
import { toast } from "sonner";
import { useAppStore } from "@/store/app";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DeckImport } from "@/components/decks/DeckImport";
import { WORD_BOOKS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { toCsv } from "@/lib/csv";

export default function DecksPage() {
  const {
    settings,
    updateSettings,
    wordsByBook,
    progress,
    decks,
    removeDeck,
    user,
    logout,
    syncNow,
    syncStatus,
    resetLocal,
    saveDeck,
  } = useAppStore();
  const [busy, setBusy] = useState(false);

  const learnedByBook = (book: string) => {
    const list = wordsByBook[book] ?? [];
    return list.filter((w) => progress[`${w.book}:${w.word.toLowerCase()}`]).length;
  };

  const exportNotebook = () => {
    const rows = Object.values(progress)
      .filter((p) => p.inNotebook || p.favorite)
      .map((p) => ({ word: p.word, meaning: `${p.book} · 错${p.wrongCount}次 · ${p.status}` }));
    if (rows.length === 0) {
      toast.error("生词本还是空的");
      return;
    }
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cet-focus-notebook-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`已导出 ${rows.length} 个生词`);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-brand-soft" /> 当前学习词书
          </CardTitle>
          <CardDescription>切换词书后，学习队列会立即按新词书重建。</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {WORD_BOOKS.map((book) => {
            const active = settings.book === book.id;
            const total = wordsByBook[book.id]?.length ?? 0;
            return (
              <button
                key={book.id}
                onClick={() => {
                  void updateSettings({ book: book.id });
                  toast.success(`已切换到 ${book.name}`);
                }}
                className={cn(
                  "focus-ring relative rounded-xl border p-4 text-left transition-colors",
                  active
                    ? "border-brand/40 bg-brand/10"
                    : "border-zinc-800 bg-zinc-950/40 hover:border-zinc-700",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-ink">{book.name}</span>
                  {active && (
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-brand text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">{book.desc}</p>
                <p className="mt-2 font-mono text-[11px] text-zinc-400">
                  已学 {learnedByBook(book.id)} / {total}
                </p>
              </button>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4 text-sky-300" /> 每日学习计划
          </CardTitle>
          <CardDescription>新词量影响今日队列，复习上限控制单日复习压力。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">每日新词</span>
                <span className="font-mono text-ink">{settings.dailyNew}</span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={settings.dailyNew}
                onChange={(e) => void updateSettings({ dailyNew: Number(e.target.value) })}
                className="mt-2 w-full accent-indigo-500"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">每日复习上限</span>
                <span className="font-mono text-ink">{settings.dailyReview}</span>
              </div>
              <input
                type="range"
                min={20}
                max={300}
                step={10}
                value={settings.dailyReview}
                onChange={(e) => void updateSettings({ dailyReview: Number(e.target.value) })}
                className="mt-2 w-full accent-indigo-500"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <SettingRow
              label="自动发音"
              hint="卡片出现时自动朗读"
              checked={settings.autoPronounce}
              onChange={(v) => void updateSettings({ autoPronounce: v })}
            />
            <SettingRow
              label="按键音效"
              hint="Web Audio 合成机械键盘声"
              checked={settings.keySound}
              onChange={(v) => void updateSettings({ keySound: v })}
            />
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
              <p className="text-xs text-zinc-300">发音口音</p>
              <Select
                value={settings.accent}
                onChange={(e) => void updateSettings({ accent: e.target.value as "en-US" | "en-GB" })}
                className="mt-2 h-9 w-full text-xs"
              >
                <option value="en-US">美音 en-US</option>
                <option value="en-GB">英音 en-GB</option>
              </Select>
            </div>
          </div>
          <p className="text-[11px] text-zinc-600">
            发音优先使用浏览器 Web Speech API，不支持时自动回退到在线词典音频。
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-4 w-4 text-emerald-400" /> 导入自定义词表
          </CardTitle>
          <CardDescription>
            粘贴或上传 CSV / TXT（<code className="text-zinc-400">word,meaning,example</code>
            ），自动去重后成为个人词书，同样接入 SRS。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeckImport />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>我的自定义词书</CardTitle>
          <CardDescription>共 {decks.length} 本，点击「开始复习」进入 SRS 队列。</CardDescription>
        </CardHeader>
        <CardContent>
          {decks.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">还没有自定义词书，先导入一份试试。</p>
          ) : (
            <div className="space-y-2">
              {decks.map((deck) => (
                <div
                  key={deck.id}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-ink">{deck.name}</p>
                    <p className="text-[11px] text-zinc-500">
                      {deck.words.length} 个词条 · 更新于{" "}
                      {new Date(deck.updatedAt).toLocaleDateString("zh-CN")}
                    </p>
                  </div>
                  <Link href={`/learn/cards?deck=${deck.id}`}>
                    <Button size="sm" variant="secondary">
                      开始复习
                    </Button>
                  </Link>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await saveDeck({ ...deck, words: [...deck.words], updatedAt: Date.now() });
                      toast.success("已刷新词书版本");
                    }}
                  >
                    同步
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-rose-300 hover:text-rose-200"
                    onClick={() => {
                      void removeDeck(deck.id);
                      toast.success("已删除词书");
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-amber-300" /> 账号与云端同步
          </CardTitle>
          <CardDescription>
            游客模式下所有数据保存在本机 IndexedDB；登录后按时间戳双向合并（Last-Write-Wins）。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
              <div>
                <p className="text-sm text-ink">{user.name ?? user.email}</p>
                <p className="text-[11px] text-zinc-500">{user.email}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || syncStatus === "syncing"}
                  onClick={async () => {
                    setBusy(true);
                    await syncNow();
                    setBusy(false);
                  }}
                >
                  <Cloud className="h-3.5 w-3.5" />
                  {syncStatus === "syncing" ? "同步中…" : "立即同步"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void logout()}>
                  <LogOut className="h-3.5 w-3.5" /> 退出
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand/5 p-4">
              <div>
                <p className="text-sm text-ink">当前为游客模式</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  注册后本机进度会自动上传，并可在多端继续学习。
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link href="/login">
                  <Button size="sm" variant="secondary">
                    登录
                  </Button>
                </Link>
                <Link href="/register">
                  <Button size="sm">注册并同步</Button>
                </Link>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={exportNotebook}>
              <Download className="h-3.5 w-3.5" /> 导出生词本 CSV
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-rose-300 hover:text-rose-200"
              onClick={async () => {
                if (!window.confirm("确定清空本机的学习进度、生词本与自定义词书？云端数据不会删除。")) return;
                await resetLocal();
                toast.success("本机数据已清空");
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> 清空本机数据
            </Button>
            <span className="text-[11px] text-zinc-600">
              <Badge tone="default">{settings.book}</Badge> 词书 ·{" "}
              {Object.keys(progress).length} 条学习记录
            </span>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-center gap-2 pb-2 text-[11px] text-zinc-600">
        <Sparkles className="h-3 w-3" />
        AI 助记在未配置 API Key 时会使用内置高质量示例，配置方式见 README / .env.example
      </div>
    </div>
  );
}

function SettingRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
      <div>
        <p className="text-xs text-zinc-300">{label}</p>
        <p className="text-[10px] text-zinc-600">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} label={label} />
    </div>
  );
}
