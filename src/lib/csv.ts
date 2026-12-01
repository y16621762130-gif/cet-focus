import type { CustomWord } from "./types";

export type ParseResult = {
  rows: CustomWord[];
  skipped: { line: number; reason: string; raw: string }[];
  duplicates: number;
};

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === "," && !inQuotes) {
      out.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(current.trim());
  return out;
}

const HEADER_WORDS = new Set(["word", "单词", "词汇", "英文", "english"]);

/**
 * Parse pasted or uploaded vocabulary. Accepts CSV (`word,meaning,example`),
 * TSV, and plain text lines (`word 释义`). A header row is optional.
 */
export function parseWordList(text: string): ParseResult {
  const rows: CustomWord[] = [];
  const skipped: ParseResult["skipped"] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");

  let delimiter: "," | "\t" | " " | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = (lines[i] ?? "").trim();
    if (!raw || raw.startsWith("#") || raw.startsWith("//")) continue;

    if (delimiter === null) {
      if (raw.includes("\t")) delimiter = "\t";
      else if (raw.includes(",")) delimiter = ",";
      else delimiter = " ";
    }

    let cells: string[];
    if (delimiter === ",") cells = splitCsvLine(raw);
    else if (delimiter === "\t") cells = raw.split("\t").map((c) => c.trim());
    else {
      const match = raw.match(/^([A-Za-z][A-Za-z'’\- ]*?)\s+(.+)$/);
      cells = match ? [match[1]!.trim(), match[2]!.trim()] : [raw];
    }

    const word = (cells[0] ?? "").trim();
    if (!word) continue;

    if (i === 0 && HEADER_WORDS.has(word.toLowerCase())) continue;

    if (!/^[A-Za-z][A-Za-z'’\- ]{0,40}$/.test(word)) {
      skipped.push({ line: i + 1, reason: "首列不是英文单词", raw });
      continue;
    }

    const meaning = (cells[1] ?? "").trim();
    if (!meaning) {
      skipped.push({ line: i + 1, reason: "缺少释义", raw });
      continue;
    }

    const key = word.toLowerCase();
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);

    rows.push({
      word: key,
      meaning: meaning.slice(0, 200),
      example: (cells[2] ?? "").trim().slice(0, 300) || undefined,
      phonetic: (cells[3] ?? "").trim().slice(0, 60) || undefined,
    });
  }

  return { rows, skipped, duplicates };
}

export function toCsv(words: CustomWord[]): string {
  const escape = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [
    "word,meaning,example",
    ...words.map((w) => [w.word, w.meaning, w.example ?? ""].map(escape).join(",")),
  ].join("\n");
}
