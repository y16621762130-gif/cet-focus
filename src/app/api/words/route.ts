import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const book = searchParams.get("book");
  const limitParam = Number(searchParams.get("limit") ?? "0");

  try {
    const words = await prisma.word.findMany({
      where: book ? { book } : undefined,
      orderBy: [{ book: "asc" }, { order: "asc" }],
      take: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : undefined,
    });
    return NextResponse.json({
      count: words.length,
      words: words.map((w) => ({
        id: w.id,
        book: w.book,
        word: w.word,
        phoneticUK: w.phoneticUK,
        phoneticUS: w.phoneticUS,
        pos: w.pos,
        meaning: w.meaning,
        roots: w.roots,
        mnemonic: w.mnemonic,
        exampleEn: w.exampleEn,
        exampleZh: w.exampleZh,
        cloze: w.cloze,
        order: w.order,
      })),
    });
  } catch {
    // Database not reachable or not seeded — the client falls back to bundled data.
    return NextResponse.json({ count: 0, words: [] }, { status: 200 });
  }
}
