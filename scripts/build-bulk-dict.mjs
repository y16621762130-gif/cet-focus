#!/usr/bin/env node
/**
 * Build the bulk vocabulary files consumed by prisma/seed.ts.
 *
 * Source: Kaiyiwing/qwerty-learner CET4_T / CET6_T dictionaries (public word
 * lists with UK/US phonetics and Chinese translations). Those carry no spoken
 * examples, etymology notes or cloze items — the curated 130-word set in
 * prisma/seed-data/ keeps those, and scripts/enrich-words.mjs fills them in for
 * the bulk words.
 *
 * Usage:
 *   node scripts/build-bulk-dict.mjs <CET4.json> <CET6.json>
 *
 * Output: prisma/seed-data/bulk/cet4.json and cet6.json, shaped as
 *   { w, uk, us, pos, m }  — short keys keep the committed payload small.
 */
import fs from "node:fs";
import path from "node:path";

/** Matches a trailing part-of-speech marker such as "(v.)" or "(vt.)". */
const POS_TAG = /\((n|vt|vi|v|adj|adv|prep|conj|pron|num|art|int|aux)\.?\)/i;
const SINGLE_WORD = /^[a-z][a-z'’-]*$/;

/** qwerty-learner uses ASCII ' for primary and , for secondary stress. */
function toIpa(raw) {
  if (!raw) return "";
  const s = String(raw)
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/'/g, "ˈ")
    .replace(/,/g, "ˌ")
    .replace(/\s+/g, "");
  return s ? `/${s}/` : "";
}

function cleanText(text) {
  return String(text)
    .replace(/\s+/g, " ")
    .replace(/\s*([，,；;、])\s*/g, "$1")
    .trim();
}

function convert(entries) {
  const out = [];
  const seen = new Set();
  let dropped = 0;

  for (const entry of entries) {
    const word = String(entry.name ?? "").trim().toLowerCase();
    if (!word || seen.has(word)) continue;
    if (!SINGLE_WORD.test(word)) {
      dropped++;
      continue;
    }

    const trans = Array.isArray(entry.trans) ? entry.trans : [];
    const posSeen = [];
    const chunks = [];

    for (const item of trans) {
      const text = String(item ?? "");
      const tag = text.match(POS_TAG)?.[1]?.toLowerCase();
      // Remove every parenthetical marker, not just the first one.
      const stripped = cleanText(text.replace(/\([^)]*\)/g, " "));
      if (!stripped) continue;
      if (tag && !posSeen.includes(tag)) posSeen.push(tag);
      chunks.push(tag ? `${tag}. ${stripped}` : stripped);
    }

    const meaning = chunks
      .join("；")
      .replace(/；+/g, "；")
      .replace(/^；|；$/g, "");
    if (!meaning) continue;

    seen.add(word);
    out.push({
      w: word,
      uk: toIpa(entry.ukphone),
      us: toIpa(entry.usphone),
      pos: posSeen.map((p) => `${p}.`).join(" & "),
      m: meaning,
    });
  }

  out.sort((a, b) => a.w.localeCompare(b.w));
  return { words: out, dropped };
}

const [, , cet4Path, cet6Path] = process.argv;
if (!cet4Path || !cet6Path) {
  console.error("usage: node scripts/build-bulk-dict.mjs <CET4.json> <CET6.json>");
  process.exit(1);
}

const outDir = path.join(process.cwd(), "prisma", "seed-data", "bulk");
fs.mkdirSync(outDir, { recursive: true });

for (const [file, name] of [
  [cet4Path, "cet4"],
  [cet6Path, "cet6"],
]) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const { words, dropped } = convert(raw);
  const target = path.join(outDir, `${name}.json`);
  fs.writeFileSync(target, JSON.stringify(words), "utf8");
  const stat = (key) => words.filter((w) => w[key]).length;
  console.log(
    `${name}: ${raw.length} source -> ${words.length} kept (dropped ${dropped} phrases) | ` +
      `pos ${stat("pos")} | uk ${stat("uk")} | us ${stat("us")} | ` +
      `avg meaning ${Math.round(words.reduce((n, w) => n + w.m.length, 0) / words.length)} chars`,
  );
}
