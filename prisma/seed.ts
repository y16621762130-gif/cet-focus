import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { CET4_WORDS } from "./seed-data/cet4";
import { CET6_WORDS } from "./seed-data/cet6";
import type { SeedWord } from "./seed-data/types";

const prisma = new PrismaClient();

type BookSeed = { book: string; words: SeedWord[] };

const BOOKS: BookSeed[] = [
  { book: "CET4", words: CET4_WORDS },
  { book: "CET6", words: CET6_WORDS },
];

async function seedWords() {
  let count = 0;
  for (const { book, words } of BOOKS) {
    const seen = new Set<string>();
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (!w) continue;
      const word = w.word.trim().toLowerCase();
      if (!word || seen.has(word)) continue;
      seen.add(word);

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
        order: i + 1,
      };

      await prisma.word.upsert({
        where: { book_word: { book, word } },
        create: data,
        update: data,
      });
      count++;
    }
  }
  console.log(`✔ seeded ${count} words`);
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
  console.log(`✔ database now holds ${total} words`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
