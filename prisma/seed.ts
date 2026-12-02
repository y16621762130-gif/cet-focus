import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import { CET4_WORDS } from "./seed-data/cet4";
import { CET6_WORDS } from "./seed-data/cet6";
import type { SeedWord } from "./seed-data/types";

const prisma = new PrismaClient();

/** Bulk dictionary row — short keys keep prisma/seed-data/bulk/*.json small. */
type BulkWord = { w: string; uk: string; us: string; pos: string; m: string };

type BookSeed = { book: string; bulkFile: "cet4" | "cet6"; words: SeedWord[] };

const BOOKS: BookSeed[] = [
  { book: "CET4", bulkFile: "cet4", words: CET4_WORDS },
  { book: "CET6", bulkFile: "cet6", words: CET6_WORDS },
];

/**
 * The curated words in seed-data/*.ts are hand-written (etymology, mnemonic,
 * bilingual example, cloze item) and always win over the bulk list, which only
 * carries spelling, phonetics and a Chinese gloss.
 */
function loadBulk(file: "cet4" | "cet6"): BulkWord[] {
  const target = path.join(process.cwd(), "prisma", "seed-data", "bulk", `${file}.json`);
  if (!fs.existsSync(target)) return [];
  return JSON.parse(fs.readFileSync(target, "utf8")) as BulkWord[];
}

async function seedWords() {
  let curatedCount = 0;
  let bulkCount = 0;

  for (const { book, bulkFile, words } of BOOKS) {
    const seen = new Set<string>();
    let order = 0;

    for (const w of words) {
      const word = w.word.trim().toLowerCase();
      if (!word || seen.has(word)) continue;
      seen.add(word);
      order += 1;

      const data = {
        book,
        word,
        phoneticUK: w.phoneticUK,
        phoneticUS: w.phoneticUS,
        pos: w.pos,
        meaning: w.meaning,
        roots: w.roots,
        mnemonic: w.mnemonic,
        exampleEn: w.exampleEn,
        exampleZh: w.exampleZh,
        cloze: JSON.stringify(w.cloze),
        order,
      };

      await prisma.word.upsert({
        where: { book_word: { book, word } },
        create: data,
        update: data,
      });
      curatedCount += 1;
    }

    // Only add bulk words that are neither curated nor already in the table, so
    // re-running the seed never duplicates rows or resets learner progress.
    const existing = new Set(
      (await prisma.word.findMany({ where: { book }, select: { word: true } })).map((r) => r.word),
    );
    const fresh = loadBulk(bulkFile).filter(
      (b) => b.w && !seen.has(b.w) && !existing.has(b.w),
    );

    if (fresh.length > 0) {
      await prisma.word.createMany({
        data: fresh.map((b) => ({
          book,
          word: b.w,
          phoneticUK: b.uk,
          phoneticUS: b.us,
          pos: b.pos,
          meaning: b.m,
          roots: "",
          mnemonic: "",
          exampleEn: "",
          exampleZh: "",
          // Empty string rather than an empty JSON object: the client already
          // treats unparsable cloze as "no question", and this saves ~300 KB
          // across the bulk list.
          cloze: "",
          order: (order += 1),
        })),
      });
      bulkCount += fresh.length;
    }
  }

  // Rows seeded before the cloze format changed still carry an empty JSON
  // object; collapse those to "" so the API payload stays small.
  const slimmed = await prisma.word.updateMany({
    where: { cloze: { contains: '"options":[]' } },
    data: { cloze: "" },
  });
  if (slimmed.count > 0) console.log(`✔ slimmed ${slimmed.count} empty cloze rows`);

  console.log(`✔ seeded ${curatedCount} curated words + ${bulkCount} bulk words`);
}

async function seedDemoUser() {
  const email = "demo@cet.focus";
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log("✔ demo user already exists (demo@cet.focus / demo1234)");
    return;
  }
  await prisma.user.create({
    data: {
      email,
      name: "示例学员",
      passwordHash: await bcrypt.hash("demo1234", 10),
    },
  });
  console.log("✔ created demo user demo@cet.focus / demo1234");
}

async function main() {
  await seedWords();
  await seedDemoUser();
  const total = await prisma.word.count();
  const byBook = await prisma.word.groupBy({ by: ["book"], _count: { _all: true } });
  console.log(`✔ database now holds ${total} words`);
  for (const row of byBook) console.log(`   ${row.book}: ${row._count._all}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
