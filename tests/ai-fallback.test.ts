import { beforeEach, describe, expect, it } from "vitest";
import {
  BANKED_CLOZE_BANK,
  TRANSLATION_BANK,
  analyzeSentenceOffline,
  baseForms,
  buildClozeVariant,
  contentWords,
  enrichWordsOffline,
  extractArticleWordsOffline,
  findConfusables,
  gradeTranslationOffline,
  levenshtein,
  lookupAny,
  pickBankedCloze,
  pickTranslationTask,
  splitClauses,
  tokenizeWords,
  type EnrichedWord,
  type WordLike,
  type WordLookup,
} from "../src/lib/ai-fallback";
import { clientKey, consume, peek, resetRateLimit } from "../src/lib/rate-limit";

// A miniature dictionary that stands in for the seeded Prisma table.
const DICT: Record<string, WordLike> = {
  abandon: {
    word: "abandon",
    pos: "v.",
    meaning: "放弃；抛弃",
    phoneticUS: "/əˈbændən/",
    roots: "a-（去）+ bandon（控制）",
    mnemonic: "放弃控制 → 放弃",
    exampleEn: "Faced with rising costs, the team had to abandon the project.",
    exampleZh: "面对不断上涨的成本，团队不得不放弃这个项目。",
  },
  abundant: {
    word: "abundant",
    pos: "adj.",
    meaning: "丰富的；充裕的",
    phoneticUS: "/əˈbʌndənt/",
    exampleEn: "The region has abundant rainfall in summer.",
    exampleZh: "该地区夏季雨量充沛。",
  },
  abandonned: {
    word: "abandonned",
    pos: "adj.",
    meaning: "（拼写错误示例）",
    exampleEn: "",
    exampleZh: "",
  },
  adopt: {
    word: "adopt",
    pos: "v.",
    meaning: "采用；收养",
    exampleEn: "Many schools have adopted the new curriculum.",
    exampleZh: "许多学校已经采用了新课程。",
  },
  adapt: {
    word: "adapt",
    pos: "v.",
    meaning: "适应；改编",
    exampleEn: "Small shops adapt their stock to local tastes.",
    exampleZh: "小商店会调整库存以适应本地口味。",
  },
  heritage: {
    word: "heritage",
    pos: "n.",
    meaning: "遗产",
    exampleEn: "Intangible cultural heritage deserves protection.",
    exampleZh: "非物质文化遗产值得保护。",
  },
};

const lookup: WordLookup = (w: string) => DICT[w.toLowerCase()] ?? null;
const POOL: WordLike[] = Object.values(DICT);

const STRONG_EN =
  "In recent years, a growing number of young people have turned their attention to intangible cultural heritage. " +
  "Beyond studying traditional craftsmanship, they showcase these skills to wider audiences via short-video platforms. " +
  "Such efforts not only safeguard traditional culture but also present the distinctive appeal of Chinese culture to the world.";

const WEAK_EN = "more and more people like it. it is very important.";

describe("text utilities", () => {
  it("computes Levenshtein distance", () => {
    expect(levenshtein("adopt", "adopt")).toBe(0);
    expect(levenshtein("adopt", "adapt")).toBe(1); // o → a, one substitution
    expect(levenshtein("abandon", "abundant")).toBe(3); // a→u, o→a, n→t
    expect(levenshtein("", "abc")).toBe(3);
    expect(levenshtein("abc", "")).toBe(3);
  });

  it("reduces inflected forms to their lemma candidates", () => {
    expect(baseForms("adopted")).toContain("adopt");
    expect(baseForms("adopting")).toContain("adopt");
    expect(baseForms("studies")).toContain("study");
    expect(baseForms("stopped")).toContain("stop");
    expect(baseForms("running")).toContain("run");
    expect(baseForms("loved")).toContain("love");
    expect(baseForms("quickly")).toContain("quick");
    // the original form always leads, so an exact hit wins
    expect(baseForms("adopt")[0]).toBe("adopt");
  });

  it("looks up an inflected token against lemmatised entries", () => {
    expect(lookupAny("adopted", lookup)?.word).toBe("adopt");
    expect(lookupAny("heritage", lookup)?.word).toBe("heritage");
    expect(lookupAny("zzzunknown", lookup)).toBeNull();
  });

  it("tokenizes and drops stop words", () => {
    const tokens = tokenizeWords("The students are not very happy about it.");
    expect(tokens).toContain("students");
    // tokenizeWords keeps every token verbatim; stop-word removal is contentWords' job
    expect(tokens).toContain("the");
    expect(tokens.every((t) => t === t.toLowerCase())).toBe(true);

    const content = contentWords("The students are not very happy about it; the students agree.");
    expect(content).toContain("students");
    expect(content).toContain("happy");
    expect(content).not.toContain("very");
    // deduplicated
    expect(content.filter((w) => w === "students")).toHaveLength(1);
  });
});

describe("translation bank", () => {
  it("ships eight complete prompts", () => {
    expect(TRANSLATION_BANK).toHaveLength(8);
    const ids = new Set(TRANSLATION_BANK.map((t) => t.id));
    expect(ids.size).toBe(8);
    for (const task of TRANSLATION_BANK) {
      expect(task.sourceZh.length).toBeGreaterThan(60);
      expect(task.keywords.length).toBeGreaterThanOrEqual(4);
      expect(task.passVersion.length).toBeGreaterThan(60);
      expect(task.highScoreVersion.length).toBeGreaterThan(60);
      expect(["culture", "tech", "society", "campus"]).toContain(task.topic);
    }
  });

  it("picks deterministically and differs between books", () => {
    expect(pickTranslationTask("CET4", [], 0).id).toBe(pickTranslationTask("CET4", [], 0).id);
    expect(pickTranslationTask("CET4", [], 0).id).not.toBe(pickTranslationTask("CET6", [], 0).id);
  });

  it("prefers a prompt that matches the learner's weak words", () => {
    const task = pickTranslationTask("CET4", ["heritage"], 999_000);
    expect(task.id).toBe("culture-ich");
  });
});

describe("offline translation grading", () => {
  it("scores a full faithful answer above a stub", () => {
    const task = TRANSLATION_BANK[0]!;
    const strong = gradeTranslationOffline({
      sourceZh: task.sourceZh,
      userEn: STRONG_EN,
      targetWords: task.keywords,
      task,
    });
    const weak = gradeTranslationOffline({
      sourceZh: task.sourceZh,
      userEn: WEAK_EN,
      targetWords: task.keywords,
      task,
    });

    expect(strong.score).toBeGreaterThan(weak.score);
    expect(strong.score).toBeGreaterThanOrEqual(10);
    expect(weak.score).toBeLessThanOrEqual(8);
    expect(strong.score).toBeLessThanOrEqual(15);
    expect(weak.score).toBeGreaterThanOrEqual(0);
  });

  it("reports mechanical errors with concrete fixes", () => {
    const grade = gradeTranslationOffline({
      sourceZh: TRANSLATION_BANK[0]!.sourceZh,
      userEn: "there have many people is interested in the the culture",
      targetWords: [],
    });
    const reasons = grade.grammarErrors.map((e) => e.reason).join(" | ");
    expect(reasons).toContain("there be");
    expect(reasons).toContain("people 为复数");
    expect(reasons).toContain("重复单词");
    expect(reasons).toContain("句首字母未大写");
  });

  it("detects terminal punctuation loss", () => {
    const grade = gradeTranslationOffline({
      sourceZh: TRANSLATION_BANK[1]!.sourceZh,
      userEn: "China has built the largest high speed rail network in the world",
      targetWords: [],
    });
    expect(grade.grammarErrors.some((e) => e.reason.includes("句末缺少标点"))).toBe(true);
  });

  it("credits target words the learner actually used", () => {
    const grade = gradeTranslationOffline({
      sourceZh: TRANSLATION_BANK[0]!.sourceZh,
      userEn: "Intangible cultural heritage is now protected through short video platforms.",
      targetWords: ["intangible cultural heritage", "short video platforms", "carbon emissions"],
    });
    expect(grade.usedTargetWords).toContain("intangible cultural heritage");
    expect(grade.usedTargetWords).toContain("short video platforms");
    expect(grade.usedTargetWords).not.toContain("carbon emissions");
  });

  it("suggests upgrades for low-scoring phrasing", () => {
    const grade = gradeTranslationOffline({
      sourceZh: TRANSLATION_BANK[0]!.sourceZh,
      userEn: WEAK_EN,
      targetWords: [],
    });
    expect(grade.upgradedExpressions.length).toBeGreaterThan(0);
    expect(grade.upgradedExpressions[0]?.advanced).toBeTruthy();
  });
});

describe("banked cloze bank", () => {
  it("ships three well-formed 15-option / 10-blank sets", () => {
    expect(BANKED_CLOZE_BANK).toHaveLength(3);

    for (const set of BANKED_CLOZE_BANK) {
      expect(set.wordBank).toHaveLength(15);
      expect(set.answers).toHaveLength(10);

      const labels = new Set(set.wordBank.map((w) => w.label));
      expect(labels.size).toBe(15);

      // exactly ten blank markers, numbered 1..10
      const markers = set.passage.match(/\[(\d+)\]/g) ?? [];
      expect(markers).toHaveLength(10);
      expect(new Set(markers).size).toBe(10);

      for (const answer of set.answers) {
        expect(labels.has(answer.label)).toBe(true);
        const option = set.wordBank.find((w) => w.label === answer.label);
        expect(option?.word).toBe(answer.word);
      }
      expect(new Set(set.answers.map((a) => a.index)).size).toBe(10);
      expect(Math.min(...set.answers.map((a) => a.index))).toBe(1);
      expect(Math.max(...set.answers.map((a) => a.index))).toBe(10);
    }
  });

  it("picks a set deterministically within the same second", () => {
    expect(pickBankedCloze(1_000).id).toBe(pickBankedCloze(1_000).id);
    expect(pickBankedCloze(1_000).id).not.toBe(pickBankedCloze(2_000).id);
  });
});

describe("offline sentence analysis", () => {
  it("splits a long sentence into labelled clauses", () => {
    const sentence =
      "Although the technology is expensive, many schools have adopted it because it saves teachers time.";
    const chunks = splitClauses(sentence);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    const joined = chunks.map((c) => c.text).join(" ");
    expect(joined).toContain("Although");
    expect(joined).toContain("because");
  });

  it("labels the main clause and known clause types", () => {
    const analysis = analyzeSentenceOffline(
      "Although the technology is expensive, many schools have adopted it because it saves teachers time.",
      lookup,
    );
    expect(analysis.mainClause.length).toBeGreaterThan(0);
    const roles = analysis.clauses.map((c) => c.role);
    expect(roles).toContain("让步状语从句");
    expect(roles).toContain("原因状语从句");
  });

  it("returns structural help but never a fabricated translation offline", () => {
    const analysis = analyzeSentenceOffline("Many schools have adopted the new curriculum.", lookup);
    expect(analysis.translation).toBe("");
    expect(analysis.literalTranslation).toContain("adopt");
    expect(analysis.keyVocab.length).toBeGreaterThan(0);
    const words = analysis.keyVocab.map((v) => v.word);
    expect(words).toContain("adopt");
  });

  it("still produces a breakdown for words missing from the dictionary", () => {
    const analysis = analyzeSentenceOffline("The zzzunknownword appeared in the zzzunknownword list.", lookup);
    expect(analysis.clauses.length).toBeGreaterThan(0);
    expect(analysis.literalTranslation).toContain("zzzunknownword");
  });
});

describe("confusable lookup", () => {
  it("finds same-stem near neighbours by edit distance", () => {
    const result = findConfusables("abandon", POOL, lookup, 3);
    expect(result.length).toBeGreaterThan(0);
    expect(result.map((c) => c.word)).toContain("abundant");
    expect(result[0]?.diff).toBeTruthy();
  });

  it("ignores words that are too far away", () => {
    const result = findConfusables("abandon", POOL, lookup, 3);
    expect(result.map((c) => c.word)).not.toContain("heritage");
  });

  it("returns nothing for very short words", () => {
    expect(findConfusables("ab", POOL, lookup)).toHaveLength(0);
  });
});

describe("offline quiz variant", () => {
  it("blanks the target word and offers four distinct options", () => {
    const variant = buildClozeVariant(DICT.abandon!, POOL);
    expect(variant).not.toBeNull();
    expect(variant!.sentence).toContain("______");
    expect(variant!.sentence).not.toMatch(/\babandon\b/i);
    expect(variant!.answer).toBe("abandon");
    expect(variant!.options).toHaveLength(4);
    expect(new Set(variant!.options).size).toBe(4);
    expect(variant!.options).toContain("abandon");
    expect(variant!.explanation).toContain("abandon");
  });

  it("returns null when the entry has no usable example", () => {
    expect(buildClozeVariant({ word: "orphan", pos: "n.", meaning: "孤儿" }, POOL)).toBeNull();
    expect(buildClozeVariant({ ...DICT.adopt!, exampleEn: "Too short" }, POOL)).toBeNull();
  });

  it("returns null when the example does not contain the word", () => {
    expect(
      buildClozeVariant({ word: "adopt", pos: "v.", meaning: "采用", exampleEn: "The curriculum changed last year." }, POOL),
    ).toBeNull();
  });
});

describe("offline enrichment", () => {
  it("fills known words from the dictionary", () => {
    const items: EnrichedWord[] = enrichWordsOffline(["abandon", "adopt", "zzz"], lookup, 10);
    expect(items).toHaveLength(3);
    expect(items[0]?.meaning).toBe("放弃；抛弃");
    expect(items[0]?.phonetic).toBe("/əˈbændən/");
    expect(items[2]?.meaning).toContain("离线模式");
  });

  it("deduplicates, lowercases and caps the batch", () => {
    const items = enrichWordsOffline(["Abandon", "abandon", "ADOPT"], lookup, 10);
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.word)).toEqual(["abandon", "adopt"]);
  });

  it("mines an article for dictionary words", () => {
    const article =
      "Intangible cultural heritage is worth protecting. Many communities adapt their traditions, " +
      "and some adopt new forms. The heritage of a region is abundant and often fragile.";
    const items = extractArticleWordsOffline(article, lookup, 20);
    const words = items.map((i) => i.word);
    expect(words).toContain("heritage");
    expect(words).toContain("adapt");
    expect(words.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(20);
  });

  it("falls back to long unknown words when the dictionary misses everything", () => {
    const items = extractArticleWordsOffline(
      "Quantumchromodynamics explains extraordinarily complicated subatomic interactions beautifully.",
      lookup,
      20,
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.word.length >= 6)).toBe(true);
  });
});

describe("rate limiting", () => {
  beforeEach(() => resetRateLimit());

  it("allows up to the limit then blocks", () => {
    for (let i = 0; i < 3; i++) {
      expect(consume("client-a", 3, 60_000, 1_000).ok).toBe(true);
    }
    const blocked = consume("client-a", 3, 60_000, 1_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBe(60_000);
  });

  it("does not extend the penalty window on blocked calls", () => {
    for (let i = 0; i < 3; i++) consume("client-b", 3, 60_000, 1_000);
    const first = consume("client-b", 3, 60_000, 1_000).retryAfterMs;
    const second = consume("client-b", 3, 60_000, 1_000).retryAfterMs;
    expect(second).toBe(first);
  });

  it("recovers once the window slides", () => {
    for (let i = 0; i < 3; i++) consume("client-c", 3, 60_000, 1_000);
    expect(consume("client-c", 3, 60_000, 1_000).ok).toBe(false);
    expect(consume("client-c", 3, 60_000, 1_000 + 60_001).ok).toBe(true);
  });

  it("keeps separate buckets per client", () => {
    for (let i = 0; i < 3; i++) consume("client-d", 3, 60_000, 1_000);
    expect(consume("client-d", 3, 60_000, 1_000).ok).toBe(false);
    expect(consume("client-e", 3, 60_000, 1_000).ok).toBe(true);
  });

  it("peeks without recording a hit", () => {
    peek("client-f", 2, 60_000, 1_000);
    peek("client-f", 2, 60_000, 1_000);
    expect(consume("client-f", 2, 60_000, 1_000).ok).toBe(true);
    expect(consume("client-f", 2, 60_000, 1_000).ok).toBe(true);
    expect(consume("client-f", 2, 60_000, 1_000).ok).toBe(false);
  });

  it("derives the client key from proxy headers", () => {
    const forwarded = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
    });
    expect(clientKey(forwarded)).toBe("203.0.113.7");

    const realIp = new Request("https://example.com", { headers: { "x-real-ip": "198.51.100.9" } });
    expect(clientKey(realIp)).toBe("198.51.100.9");

    const none = new Request("https://example.com");
    expect(clientKey(none)).toBe("unknown");
  });
});
