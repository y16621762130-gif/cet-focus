"use client";

import { useMemo, useRef, useState } from "react";
import { FileText, Upload, CheckCircle2, AlertTriangle, ClipboardPaste } from "lucide-react";
import { toast } from "sonner";
import { Textarea, Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { parseWordList } from "@/lib/csv";
import { useAppStore } from "@/store/app";
import { uid } from "@/lib/utils";
import type { CustomWord } from "@/lib/types";

export function DeckImport({ onImported }: { onImported?: () => void }) {
  const { wordsByBook, decks, saveDeck } = useAppStore();
  const [raw, setRaw] = useState("");
  const [name, setName] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => parseWordList(raw), [raw]);

  const builtIn = useMemo(() => {
    const set = new Set<string>();
    for (const list of Object.values(wordsByBook)) {
      for (const w of list) set.add(w.word.toLowerCase());
    }
    for (const d of decks) for (const w of d.words) set.add(w.word.toLowerCase());
    return set;
  }, [wordsByBook, decks]);

  const fresh = useMemo(
    () => parsed.rows.filter((r) => !builtIn.has(r.word.toLowerCase())),
    [parsed.rows, builtIn],
  );
  const duplicateCount = parsed.rows.length - fresh.length + parsed.duplicates;

  const handleFile = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      toast.error("文件超过 2MB，请拆分后再导入");
      return;
    }
    const text = await file.text();
    setRaw(text);
    setFileName(file.name);
    if (!name) setName(file.name.replace(/\.(csv|txt)$/i, ""));
    toast.success(`已读取 ${file.name}`);
  };

  const doImport = async () => {
    if (fresh.length === 0) {
      toast.error("没有可导入的新词条");
      return;
    }
    const deckName = name.trim() || `自定义词表 ${new Date().toLocaleDateString("zh-CN")}`;
    const words: CustomWord[] = fresh.map((r) => ({
      word: r.word,
      meaning: r.meaning,
      example: r.example,
      phonetic: r.phonetic,
    }));
    await saveDeck({
      id: uid("deck"),
      name: deckName,
      words,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    toast.success(`已导入 ${words.length} 个词条到「${deckName}」`);
    setRaw("");
    setName("");
    setFileName(null);
    if (fileRef.current) fileRef.current.value = "";
    onImported?.();
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-dashed border-zinc-700/80 bg-zinc-950/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <FileText className="h-4 w-4 text-zinc-500" />
            支持 CSV / TXT，列格式 <code className="rounded bg-zinc-900 px-1 text-zinc-300">word,meaning,example</code>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> 上传文件
            </Button>
          </div>
        </div>
        {fileName && <p className="mt-2 text-[11px] text-zinc-500">当前文件：{fileName}</p>}
      </div>

      <div>
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
          <ClipboardPaste className="h-3 w-3" /> 或直接粘贴内容
        </div>
        <Textarea
          rows={6}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder={"word,meaning,example\nabandon,放弃,They abandoned the plan.\nbenefit,益处,Exercise has many benefits."}
          className="font-mono text-xs"
        />
      </div>

      {parsed.rows.length > 0 && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Badge tone="emerald">
              <CheckCircle2 className="h-3 w-3" /> 可导入 {fresh.length}
            </Badge>
            {duplicateCount > 0 && (
              <Badge tone="amber">
                <AlertTriangle className="h-3 w-3" /> 已去重 {duplicateCount}
              </Badge>
            )}
            {parsed.skipped.length > 0 && (
              <Badge tone="rose">
                <AlertTriangle className="h-3 w-3" /> 跳过 {parsed.skipped.length}
              </Badge>
            )}
          </div>

          <div className="mt-2 max-h-40 overflow-y-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="text-zinc-600">
                <tr>
                  <th className="py-1 font-normal">单词</th>
                  <th className="py-1 font-normal">释义</th>
                  <th className="py-1 font-normal">例句</th>
                </tr>
              </thead>
              <tbody className="text-zinc-400">
                {fresh.slice(0, 30).map((r) => (
                  <tr key={r.word} className="border-t border-zinc-800/60">
                    <td className="py-1 font-mono text-ink">{r.word}</td>
                    <td className="py-1">{r.meaning}</td>
                    <td className="truncate py-1 text-zinc-600">{r.example ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {fresh.length > 30 && (
              <p className="pt-2 text-[11px] text-zinc-600">还有 {fresh.length - 30} 条未展示…</p>
            )}
          </div>

          {parsed.skipped.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-zinc-800/60 pt-2 text-[11px] text-rose-300/80">
              {parsed.skipped.slice(0, 3).map((s) => (
                <li key={`${s.line}-${s.raw}`}>
                  第 {s.line} 行：{s.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="词书名称，如「考研补充分类」"
          className="h-10 max-w-xs text-xs"
        />
        <Button onClick={() => void doImport()} disabled={fresh.length === 0}>
          导入为自定义词书
        </Button>
      </div>
    </div>
  );
}
