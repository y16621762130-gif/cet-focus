#!/usr/bin/env node
/**
 * Fill in the rich study fields (etymology, mnemonic, bilingual example, cloze
 * item) for bulk-imported words, using any OpenAI-compatible chat endpoint.
 *
 * The 130 curated words in prisma/seed-data already carry these fields; the
 * ~4800 bulk words only have spelling, phonetics and a gloss. This script asks
 * a model for the missing pieces and writes them straight into the database.
 *
 * Configuration comes from .env (same keys the app uses):
 *   AI_API_KEY   required   — e.g. sk-... (OpenAI, DeepSeek, Moonshot, proxy)
 *   AI_BASE_URL  optional   — default https://api.openai.com/v1
 *   AI_MODEL     optional   — default gpt-4o-mini
 *
 * Usage:
 *   node scripts/enrich-words.mjs --book CET4 --limit 40
 *   node scripts/enrich-words.mjs --book CET4 --limit 40 --dry-run
 *   node scripts/enrich-words.mjs --all            # every word missing examples
 *
 * Each run resumes where the last one stopped: words that already have
 * exampleEn are skipped, so it is safe to interrupt and re-run.
 */
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function loadEnv() {
  const file = path.join(process.cwd(), ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    const key = m[1];
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function parseArgs(argv) {
  const args = { book: null, limit: 20, all: false, dryRun: false, batch: 8, concurrency: 2 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--book") args.book = argv[++i]?.toUpperCase() ?? null;
    else if (a === "--limit") args.limit = Number(argv[++i] ?? args.limit);
    else if (a === "--batch") args.batch = Number(argv[++i] ?? args.batch);
    else if (a === "--concurrency") args.concurrency = Number(argv[++i] ?? args.concurrency);
    else if (a === "--all") args.all = true;
    else if (a === "--dry-run") args.dryRun = true;
  }
  return args;
}

const SYSTEM_PROMPT = `你是资深英语词汇教研员，为四六级考生编写高质量词条。
对每个给定单词输出一条 JSON 对象，字段严格如下：
- word: 原单词（小写）
- pos: 词性缩写，如 "v." "n." "adj." 或组合 "v. & n."；依据给出的释义判断
- roots: 词根词缀拆解，中文说明，如 "ab-(away，离开) + sorb(吸) → 吸走 → 吸收"；无可靠词根时给出构词联想，不要编造错误词源
- mnemonic: 中文记忆法，一到两句，具体可想象，避免空话
- exampleEn: 一个地道的英文例句，10~20 词，语境贴近四六级阅读/写作
- exampleZh: 该例句的中文翻译
- cloze: { sentence: 用 "______" 挖空目标词的英文句子（真题风格、语境清晰）, answer: 目标词, options: [四个选项，含答案，其余三个为形近或义近干扰项], explanation: 中文解析，说明为何选它、其他项为何不合适 }

要求：
1. 只输出 JSON 数组，不要 Markdown 代码块、不要解释文字。
2. 数组长度必须与输入单词数一致，顺序一致。
3. 释义必须与给定的中文释义一致，不要另起词义。
4. 例句不能包含目标词以外的生僻词，句子要通顺自然。`;

async function callModel(words) {
  const base = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  const key = process.env.AI_API_KEY;
  if (!key) throw new Error("AI_API_KEY is empty — set it in .env first");

  const userContent = words
    .map((w) => `单词: ${w.word}\n词性(参考): ${w.pos || "未知"}\n释义: ${w.meaning}`)
    .join("\n\n");

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `请为以下 ${words.length} 个单词生成词条：\n\n${userContent}` },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`model call failed ${res.status}: ${body.slice(0, 300)}`);
  }

  const json = await res.json();
  const text = json.choices?.[0]?.message?.content ?? "";
  const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) throw new Error("model did not return a JSON array");
  return parsed;
}

function isValid(item) {
  return (
    item &&
    typeof item.word === "string" &&
    typeof item.exampleEn === "string" &&
    item.exampleEn.length > 10 &&
    typeof item.exampleZh === "string" &&
    item.cloze &&
    Array.isArray(item.cloze.options) &&
    item.cloze.options.length === 4
  );
}

async function enrichBatch(batch, { dryRun }) {
  const items = await callModel(batch);
  const byWord = new Map(items.map((i) => [String(i.word ?? "").toLowerCase(), i]));
  let updated = 0;

  for (const word of batch) {
    const item = byWord.get(word.word);
    if (!item || !isValid(item)) {
      console.warn(`  ! skipped ${word.word} (model output incomplete)`);
      continue;
    }
    if (dryRun) {
      console.log(`  ~ ${word.word}: ${item.exampleEn}`);
      continue;
    }
    await prisma.word.update({
      where: { book_word: { book: word.book, word: word.word } },
      data: {
        pos: item.pos ? String(item.pos) : word.pos,
        roots: String(item.roots ?? ""),
        mnemonic: String(item.mnemonic ?? ""),
        exampleEn: String(item.exampleEn),
        exampleZh: String(item.exampleZh),
        cloze: JSON.stringify({
          sentence: String(item.cloze.sentence ?? ""),
          answer: String(item.cloze.answer ?? word.word),
          options: item.cloze.options.map(String),
          explanation: String(item.cloze.explanation ?? ""),
        }),
      },
    });
    updated++;
  }
  return updated;
}

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));

  if (!process.env.AI_API_KEY) {
    console.error(
      "✖ AI_API_KEY 为空。请在 .env 中填入 OpenAI 兼容接口的 Key 后重试\n" +
        "  AI_API_KEY=\"sk-...\"\n  AI_BASE_URL=\"https://api.openai.com/v1\"  # 或 DeepSeek 等\n" +
        "  AI_MODEL=\"gpt-4o-mini\"",
    );
    process.exit(1);
  }

  const where = { exampleEn: "" };
  if (args.book) where.book = args.book;

  const total = await prisma.word.count({ where });
  const take = args.all ? total : Math.min(args.limit, total);
  const words = await prisma.word.findMany({
    where,
    orderBy: [{ book: "asc" }, { order: "asc" }],
    take,
    select: { book: true, word: true, pos: true, meaning: true },
  });

  console.log(
    `待补全: ${total} 词（本次处理 ${words.length}）| 模型 ${process.env.AI_MODEL || "gpt-4o-mini"}` +
      `${args.dryRun ? " | dry-run" : ""}`,
  );
  if (words.length === 0) return;

  const batches = [];
  for (let i = 0; i < words.length; i += args.batch) batches.push(words.slice(i, i + args.batch));

  let done = 0;
  let failed = 0;
  let cursor = 0;

  async function worker(id) {
    while (cursor < batches.length) {
      const batch = batches[cursor++];
      try {
        const n = await enrichBatch(batch, args);
        done += n;
        console.log(`[w${id}] 批次完成 ${done}/${words.length}（刚更新 ${n}）`);
      } catch (err) {
        failed += batch.length;
        console.warn(`[w${id}] 批次失败: ${err.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, args.concurrency) }, (_, i) => worker(i)));

  const remaining = await prisma.word.count({ where });
  console.log(`✔ 本次更新 ${done} 词，失败 ${failed}；剩余待补全 ${remaining} 词`);
  if (remaining > 0) console.log("  再次运行本脚本即可继续（已完成的词会自动跳过）");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
