/**
 * Offline engines that keep every AI surface usable when the model is
 * unavailable (no key, auth error, quota, timeout, breaker open or client
 * rate limited).
 *
 * Everything here is a pure function taking explicit inputs — no network, no
 * Prisma, no `server-only` — so it can be unit tested and imported from both
 * the route handlers and (type-only) the client. Database lookups are passed
 * in as a callback by the caller.
 */

// ---------------------------------------------------------------- shared types

export type WordLike = {
  word: string;
  pos: string;
  meaning: string;
  phoneticUK?: string;
  phoneticUS?: string;
  roots?: string;
  mnemonic?: string;
  exampleEn?: string;
  exampleZh?: string;
};

export type WordLookup = (word: string) => WordLike | null | undefined;

export type Confusable = { word: string; meaning: string; diff: string };

export type ClozeShape = {
  sentence: string;
  answer: string;
  options: string[];
  explanation: string;
};

// ------------------------------------------------------------- text utilities

/** Levenshtein distance, iterative with a single row (O(min(a,b)) space). */
export function levenshtein(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  let prev = new Array<number>(t.length + 1);
  let curr = new Array<number>(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    const sc = s[i - 1] ?? "";
    for (let j = 1; j <= t.length; j++) {
      const cost = sc === (t[j - 1] ?? "") ? 0 : 1;
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[t.length] ?? t.length;
}

const STOP_WORDS = new Set(
  `a an the and or but if then than that this these those there here of to in on at by for with from as is are was were be been being am do does did doing have has had having
   it its it's they them their he she his her him we us our you your i me my not no nor so such very too also just only even still yet can could may might must shall should will would
   about above after again against all any because before below between both during each few more most other some own same up down out off over under once while when where which who whom whose why how
   into through during without within across among along around behind beyond near since until upon`
    .split(/\s+/)
    .filter(Boolean),
);

export function tokenizeWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z'-]{1,}/g) ?? []).filter((w) => w.length > 1);
}

export function contentWords(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of tokenizeWords(text)) {
    if (STOP_WORDS.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

/** Rough syllable-free estimate: word length is a decent CET difficulty proxy. */
function difficultyScore(word: string): number {
  return word.length;
}

/**
 * Candidate base forms for an inflected token, most likely first.
 * The dictionary stores lemmas ("adopt"), but running text carries "adopted",
 * "adopting", "adopts" — without this the offline engines miss most matches.
 */
export function baseForms(word: string): string[] {
  const w = word.toLowerCase();
  const out: string[] = [w];
  const add = (s: string) => {
    if (s.length >= 2 && !out.includes(s)) out.push(s);
  };

  if (w.endsWith("ies") && w.length > 4) add(`${w.slice(0, -3)}y`);
  if (w.endsWith("ied") && w.length > 4) add(`${w.slice(0, -3)}y`);
  if (w.endsWith("es") && w.length > 3) add(w.slice(0, -2));
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) add(w.slice(0, -1));
  if (w.endsWith("ed") && w.length > 4) {
    add(w.slice(0, -2));
    add(w.slice(0, -1)); // adopted → adopt (also covers "loved" → "love")
  }
  if (w.endsWith("ing") && w.length > 5) {
    add(w.slice(0, -3));
    add(`${w.slice(0, -3)}e`);
  }
  if (w.endsWith("ly") && w.length > 4) add(w.slice(0, -2));
  if (w.endsWith("er") && w.length > 4) {
    add(w.slice(0, -2));
    add(w.slice(0, -1));
  }
  if (w.endsWith("est") && w.length > 5) {
    add(w.slice(0, -3));
    add(w.slice(0, -2));
  }

  // Doubled consonant before a suffix: stop|p|ed → stop, ru|n|ning → run.
  const doubled = w.match(/^(.*)([bcdfghjklmnpqrstvwxz])\2(ed|ing|er|est)$/);
  if (doubled?.[1] && doubled[2]) add(doubled[1] + doubled[2]);

  return out;
}

/** Look a token up by its base form(s); returns the lemma entry or null. */
export function lookupAny(word: string, lookup: WordLookup): WordLike | null {
  for (const form of baseForms(word)) {
    const hit = lookup(form);
    if (hit) return hit;
  }
  return null;
}

// ------------------------------------------------------- 1. translation engine

export type TranslationTopic = "culture" | "tech" | "society" | "campus";

export type TranslationTask = {
  id: string;
  topic: TranslationTopic;
  sourceZh: string;
  keywords: string[];
  passVersion: string;
  highScoreVersion: string;
};

/** Eight CET-style translation prompts, one per common exam theme. */
export const TRANSLATION_BANK: TranslationTask[] = [
  {
    id: "culture-ich",
    topic: "culture",
    sourceZh:
      "近年来，越来越多的年轻人开始关注非物质文化遗产。他们不仅学习传统技艺，还通过短视频平台把这些技艺介绍给更多人。这种做法既保护了传统文化，也让世界看到了中国文化的独特魅力。",
    keywords: ["intangible cultural heritage", "traditional crafts", "short video platforms", "preserve", "unique charm"],
    passVersion:
      "In recent years, more and more young people have begun to pay attention to intangible cultural heritage. They not only learn traditional crafts but also introduce these skills to more people through short video platforms. This practice has protected traditional culture and let the world see the unique charm of Chinese culture.",
    highScoreVersion:
      "In recent years, a growing number of young people have turned their attention to intangible cultural heritage. Beyond studying traditional craftsmanship, they showcase these skills to wider audiences via short-video platforms. Such efforts not only safeguard traditional culture but also present the distinctive appeal of Chinese culture to the world.",
  },
  {
    id: "tech-hsr",
    topic: "tech",
    sourceZh:
      "中国高铁网络已成为世界上规模最大的高速铁路系统。它不仅大大缩短了城市之间的旅行时间，还促进了沿线地区的经济发展。如今，高铁已成为许多人出行的首选方式。",
    keywords: ["high-speed rail network", "travel time", "economic development", "along the route", "first choice"],
    passVersion:
      "China's high-speed rail network has become the largest in the world. It has greatly shortened travel time between cities and promoted the economic development of areas along the route. Today, high-speed rail has become the first choice for many people when travelling.",
    highScoreVersion:
      "China now operates the world's largest high-speed rail network. It has dramatically cut journey times between cities while boosting the economic development of the regions it passes through. For many travellers today, high-speed rail has become the preferred mode of transport.",
  },
  {
    id: "tech-new-energy",
    topic: "tech",
    sourceZh:
      "随着新能源汽车的普及，越来越多的家庭选择电动车作为代步工具。充电设施的不断完善，使得长途出行变得更加方便。这一变化有助于减少碳排放，改善城市空气质量。",
    keywords: ["new energy vehicles", "electric cars", "charging facilities", "long-distance travel", "carbon emissions"],
    passVersion:
      "With the popularity of new energy vehicles, more and more families choose electric cars for daily travel. The continuous improvement of charging facilities has made long-distance travel more convenient. This change helps reduce carbon emissions and improve urban air quality.",
    highScoreVersion:
      "As new energy vehicles gain popularity, a growing number of families are turning to electric cars for everyday transport. Better charging facilities have made long-distance journeys far more convenient. The shift helps cut carbon emissions and improve urban air quality.",
  },
  {
    id: "tech-digital",
    topic: "tech",
    sourceZh:
      "数字经济正在改变人们的生活方式。移动支付、在线教育以及远程办公已经成为日常。专家指出，数字技术的发展不仅创造了大量就业机会，也对劳动者的技能提出了更高要求。",
    keywords: ["digital economy", "mobile payment", "online education", "remote work", "job opportunities"],
    passVersion:
      "The digital economy is changing the way people live. Mobile payment, online education and remote work have become part of daily life. Experts point out that the development of digital technology not only creates many job opportunities but also sets higher demands on workers' skills.",
    highScoreVersion:
      "The digital economy is reshaping how people live. Mobile payments, online education and remote working have become everyday realities. According to experts, advances in digital technology have created a wealth of jobs while placing higher demands on the skills of the workforce.",
  },
  {
    id: "society-rural",
    topic: "society",
    sourceZh:
      "乡村振兴战略实施以来，许多农村地区的面貌发生了巨大变化。道路更加平坦，网络覆盖更加完善，越来越多的年轻人选择返乡创业。这为当地带来了新的活力。",
    keywords: ["rural revitalization", "rural areas", "internet coverage", "return to their hometowns", "bring new vitality"],
    passVersion:
      "Since the rural revitalization strategy was carried out, the appearance of many rural areas has changed greatly. Roads are smoother, internet coverage is better, and more young people choose to return to their hometowns to start businesses. This has brought new vitality to these places.",
    highScoreVersion:
      "Since the rural revitalization strategy was launched, many rural areas have been transformed. Roads are smoother and internet coverage more complete, and a growing number of young people are choosing to return home to start businesses, injecting fresh vitality into their communities.",
  },
  {
    id: "society-reading",
    topic: "society",
    sourceZh:
      "全民阅读活动在全国范围内广泛开展。城市里出现了越来越多的公共图书馆和社区书店，人们可以利用闲暇时间读书。研究表明，坚持阅读有助于提高人们的思维能力和表达能力。",
    keywords: ["nationwide reading", "public libraries", "community bookstores", "leisure time", "thinking ability"],
    passVersion:
      "Nationwide reading activities are being carried out widely across the country. More and more public libraries and community bookstores have appeared in cities, and people can use their leisure time to read. Studies show that keeping reading helps improve people's thinking and expressive ability.",
    highScoreVersion:
      "Reading campaigns are being rolled out across the country. Cities now boast more public libraries and community bookstores, giving people the chance to read in their spare time. Research suggests that regular reading sharpens both thinking and powers of expression.",
  },
  {
    id: "campus-education",
    topic: "campus",
    sourceZh:
      "越来越多的大学生选择参加社会实践和志愿活动。通过这些活动，他们不仅能够把课堂知识运用到实际中，还提高了沟通能力和团队合作能力。许多学生表示，这些经历对他们今后的职业发展很有帮助。",
    keywords: ["college students", "social practice", "volunteer activities", "communication skills", "teamwork", "career development"],
    passVersion:
      "More and more college students choose to take part in social practice and volunteer activities. Through these activities, they can not only apply classroom knowledge to practice but also improve their communication and teamwork skills. Many students say these experiences are very helpful for their future career development.",
    highScoreVersion:
      "A growing number of college students are taking part in social practice and volunteer work. Such activities allow them to apply what they learn in class to real situations while sharpening their communication and teamwork skills. Many students say the experience will prove valuable in their future careers.",
  },
  {
    id: "society-health",
    topic: "society",
    sourceZh:
      "随着生活水平的提高，人们对健康的关注程度不断增加。越来越多的人开始坚持锻炼，注意饮食搭配，并定期进行体检。健康的生活方式正在成为社会共识。",
    keywords: ["living standards", "pay attention to health", "regular exercise", "diet", "physical examination", "healthy lifestyle"],
    passVersion:
      "With the improvement of living standards, people pay more and more attention to health. More and more people begin to keep exercising, watch their diet and have regular physical examinations. A healthy lifestyle is becoming a social consensus.",
    highScoreVersion:
      "As living standards rise, health has moved steadily up people's agendas. A growing number of people exercise regularly, watch what they eat and undergo periodic medical check-ups. A healthy lifestyle is becoming widely accepted across society.",
  },
];

export function pickTranslationTask(
  book?: string,
  targetWords: string[] = [],
  seed = Date.now(),
): TranslationTask {
  // Prefer a task whose keywords overlap the learner's weak words.
  const lowered = targetWords.map((w) => w.toLowerCase());
  if (lowered.length > 0) {
    const hit = TRANSLATION_BANK.find((task) =>
      task.keywords.some((k) => lowered.some((w) => k.toLowerCase().includes(w))),
    );
    if (hit) return hit;
  }
  const offset = book === "CET6" ? 4 : 0;
  return (
    TRANSLATION_BANK[(Math.floor(seed / 1000) + offset) % TRANSLATION_BANK.length] ?? TRANSLATION_BANK[0]!
  );
}

export type TranslationGrade = {
  score: number;
  scoreLevel: string;
  usedTargetWords: string[];
  grammarErrors: { original: string; fixed: string; reason: string }[];
  upgradedExpressions: { basic: string; advanced: string; note: string }[];
  passVersion: string;
  highScoreVersion: string;
};

const UPGRADE_PAIRS: { basic: RegExp; advanced: string; note: string }[] = [
  { basic: /\bmore and more\b/gi, advanced: "a growing number of", note: "「越来越多」在作文中升级为 a growing number of，比 more and more 更书面" },
  { basic: /\bvery important\b/gi, advanced: "of great importance", note: "very important 偏口语，书面语用 of great importance" },
  { basic: /\bmany people\b/gi, advanced: "a considerable number of people", note: "many people 过于直白，高分表达更具体" },
  { basic: /\bthink\b/gi, advanced: "hold the view that", note: "表达观点时用 hold the view that 更符合四六级写作语域" },
  { basic: /\bget better\b/gi, advanced: "improve steadily", note: "get better 口语化，改用 improve steadily" },
  { basic: /\bhelp sb\.?\b/gi, advanced: "be conducive to", note: "help 可用 be conducive to 提升正式度" },
  { basic: /\bin my opinion\b/gi, advanced: "from my perspective", note: "in my opinion 使用过于频繁，可换 from my perspective" },
  { basic: /\bplay an important role\b/gi, advanced: "play a pivotal role", note: "pivotal 比 important 更具分数" },
];

/**
 * Local rule-based grading. Not a substitute for the model — it checks what can
 * be checked mechanically: length adequacy, target-word coverage, sentence
 * capitalisation, terminal punctuation, repeated words and a handful of
 * low-scoring expressions.
 */
export function gradeTranslationOffline(input: {
  sourceZh: string;
  userEn: string;
  targetWords?: string[];
  task?: TranslationTask;
}): TranslationGrade {
  const { sourceZh, userEn } = input;
  const targetWords = (input.targetWords ?? []).map((w) => w.toLowerCase());
  const task = input.task ?? findTaskForSource(sourceZh);

  const words = tokenizeWords(userEn);
  const wordCount = words.length;
  const sentences = userEn.split(/[.!?]+/).filter((s) => s.trim().length > 0);
  const grammarErrors: TranslationGrade["grammarErrors"] = [];

  // Length: Chinese chars → expected English words (roughly 1 char ≈ 0.55 words).
  const expected = Math.max(8, Math.round(sourceZh.replace(/\s/g, "").length * 0.55));
  const lengthRatio = expected > 0 ? Math.min(1, wordCount / expected) : 0;

  if (wordCount < expected * 0.5) {
    grammarErrors.push({
      original: "（整段）",
      fixed: "（需补充内容）",
      reason: `译文仅 ${wordCount} 词，原文约需 ${expected} 词，存在漏译或句子不完整`,
    });
  }

  // Capitalisation and terminal punctuation.
  const trimmed = userEn.trim();
  if (trimmed && /^[a-z]/.test(trimmed)) {
    grammarErrors.push({
      original: trimmed.slice(0, 24) + (trimmed.length > 24 ? "…" : ""),
      fixed: trimmed.charAt(0).toUpperCase() + trimmed.slice(1, 24),
      reason: "句首字母未大写",
    });
  }
  if (trimmed && !/[.!?]$/.test(trimmed)) {
    grammarErrors.push({
      original: trimmed.slice(-20),
      fixed: trimmed.slice(-20) + ".",
      reason: "句末缺少标点",
    });
  }

  // Repeated consecutive words: "the the".
  const dup = userEn.match(/\b([a-zA-Z]+)\s+\1\b/i);
  if (dup) {
    grammarErrors.push({
      original: dup[0],
      fixed: dup[1] ?? dup[0],
      reason: "重复单词",
    });
  }

  // Common Chinglish / agreement slips.
  if (/\bthere have\b/i.test(userEn)) {
    grammarErrors.push({ original: "there have", fixed: "there are", reason: "there be 句型中不能用 have" });
  }
  if (/\bpeople is\b/i.test(userEn)) {
    grammarErrors.push({ original: "people is", fixed: "people are", reason: "people 为复数，谓语用 are" });
  }
  if (/\binformations?\b/i.test(userEn)) {
    grammarErrors.push({ original: "information(s)", fixed: "information", reason: "information 是不可数名词，不加 s" });
  }
  if (/\baccording to me\b/i.test(userEn)) {
    grammarErrors.push({ original: "according to me", fixed: "in my view", reason: "according to 不用于第一人称观点" });
  }

  // Target word coverage.
  const usedTargetWords: string[] = [];
  for (const w of targetWords) {
    if (!w) continue;
    const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[a-z]{0,3}\\b`, "i");
    if (re.test(userEn)) usedTargetWords.push(w);
  }

  // Upgrade suggestions.
  const upgradedExpressions: TranslationGrade["upgradedExpressions"] = [];
  for (const pair of UPGRADE_PAIRS) {
    pair.basic.lastIndex = 0;
    const m = userEn.match(pair.basic);
    if (m && m[0]) {
      upgradedExpressions.push({ basic: m[0], advanced: pair.advanced, note: pair.note });
      if (upgradedExpressions.length >= 4) break;
    }
  }

  // Scoring: start mid-band, adjust for coverage / length / errors.
  let score = 8;
  score += Math.round(lengthRatio * 4) - 2; // -2 .. +2
  score += Math.min(2, usedTargetWords.length);
  score -= Math.min(4, grammarErrors.length);
  score = Math.max(0, Math.min(15, score));

  const bandOf = (s: number): string => {
    if (s >= 13) return "优秀 · 折合约 92/106.5 分";
    if (s >= 11) return "良好 · 折合约 78/106.5 分";
    if (s >= 9) return "及格 · 折合约 64/106.5 分";
    if (s >= 6) return "偏弱 · 折合约 43/106.5 分";
    return "待加强 · 折合约 28/106.5 分";
  };

  return {
    score,
    scoreLevel: bandOf(score),
    usedTargetWords,
    grammarErrors,
    upgradedExpressions,
    passVersion: task?.passVersion ?? "",
    highScoreVersion: task?.highScoreVersion ?? "",
  };
}

function findTaskForSource(sourceZh: string): TranslationTask | undefined {
  return TRANSLATION_BANK.find((t) => t.sourceZh === sourceZh || sourceZh.includes(t.sourceZh.slice(0, 12)));
}

// --------------------------------------------------- 2. banked cloze (15→10)

export type BankedClozeQuestion = {
  id: string;
  title: string;
  passage: string;
  wordBank: { label: string; word: string; pos: string; meaning: string }[];
  answers: {
    index: number;
    label: string;
    word: string;
    posReason: string;
    explanation: string;
  }[];
};

/** Three full CET-style 15-word-bank / 10-blank sets. */
export const BANKED_CLOZE_BANK: BankedClozeQuestion[] = [
  {
    id: "banked-campus-1",
    title: "The Quiet Revolution in Campus Libraries",
    passage:
      "University libraries in China are no longer the silent halls they used to be. Many of them have been [1] into flexible study spaces where students can discuss projects, record podcasts or simply take a nap between classes. Librarians say the change was driven less by budgets than by student demand: a survey found that 68 percent of undergraduates visited the library primarily to [2] with others. Yet the redesign also raises questions. Some faculty members worry that the new atmosphere may [3] the concentration that serious reading requires. Others argue that a library should [4] the many different ways people learn. What most agree on is that digital resources have [5] the role of the physical building. When nearly every journal can be [6] online, the library's value lies in the expertise of its staff and the chance encounters it [7]. Several universities have [8] this insight into practice by hiring subject librarians who [9] students individually. Whether such experiments will [10] the test of time remains to be seen.",
    wordBank: [
      { label: "A", word: "accessed", pos: "v-ed", meaning: "获取；访问" },
      { label: "B", word: "accommodate", pos: "v.", meaning: "容纳；适应" },
      { label: "C", word: "collaborate", pos: "v.", meaning: "合作" },
      { label: "D", word: "complicated", pos: "adj.", meaning: "复杂的" },
      { label: "E", word: "decline", pos: "n./v.", meaning: "下降" },
      { label: "F", word: "facilitates", pos: "v.", meaning: "促进；使便利" },
      { label: "G", word: "impacted", pos: "v-ed", meaning: "影响" },
      { label: "H", word: "insight", pos: "n.", meaning: "洞察；见解" },
      { label: "I", word: "maintain", pos: "v.", meaning: "保持" },
      { label: "J", word: "obstacle", pos: "n.", meaning: "障碍" },
      { label: "K", word: "put", pos: "v-ed", meaning: "放置" },
      { label: "L", word: "stand", pos: "v.", meaning: "承受；经受" },
      { label: "M", word: "transformed", pos: "v-ed", meaning: "改造；转变" },
      { label: "N", word: "weaken", pos: "v.", meaning: "削弱" },
      { label: "O", word: "welcome", pos: "v.", meaning: "欢迎" },
    ],
    answers: [
      {
        index: 1,
        label: "M",
        word: "transformed",
        posReason: "空前 be … into，需过去分词；句意为「被改造成」",
        explanation: "have been transformed into 表示「已被改造为」，与后文 flexible study spaces 匹配",
      },
      {
        index: 2,
        label: "C",
        word: "collaborate",
        posReason: "to + 动词原形，且后接 with others",
        explanation: "collaborate with 是固定搭配，指与他人合作，与「讨论、录制播客」呼应",
      },
      {
        index: 3,
        label: "N",
        word: "weaken",
        posReason: "may + 动词原形",
        explanation: "weaken the concentration 指削弱专注力，符合 faculty 的担忧",
      },
      {
        index: 4,
        label: "B",
        word: "accommodate",
        posReason: "should + 动词原形",
        explanation: "accommodate 表示容纳、适应多种学习方式，与 the many different ways 搭配",
      },
      {
        index: 5,
        label: "G",
        word: "impacted",
        posReason: "have + 过去分词",
        explanation: "have impacted the role 表示数字资源影响了实体建筑的角色",
      },
      {
        index: 6,
        label: "A",
        word: "accessed",
        posReason: "can be + 过去分词（被动）",
        explanation: "be accessed online 指期刊可在线上获取",
      },
      {
        index: 7,
        label: "F",
        word: "facilitates",
        posReason: "主语 it + 第三人称单数谓语",
        explanation: "the chance encounters it facilitates 意为「它所促成的偶遇」",
      },
      {
        index: 8,
        label: "K",
        word: "put",
        posReason: "have + 过去分词",
        explanation: "put an insight into practice 是固定表达，意为把见解付诸实践",
      },
      {
        index: 9,
        label: "I",
        word: "maintain",
        posReason: "who + 动词原形（复数先行词）",
        explanation: "maintain students individually 指为学生提供持续性支持",
      },
      {
        index: 10,
        label: "L",
        word: "stand",
        posReason: "will + 动词原形",
        explanation: "stand the test of time 是固定搭配，意为经得起时间考验",
      },
    ],
  },
  {
    id: "banked-tech-1",
    title: "When Algorithms Write the News",
    passage:
      "Newsrooms around the world are quietly [1] automated systems to draft routine reports on sports results, stock movements and weather. Supporters say the technology frees journalists from repetitive work and allows them to [2] on investigation. Critics, however, warn that speed may come at the cost of accuracy. An algorithm can [3] a figure from a database and publish it within seconds, but it cannot judge whether that figure is plausible. Several major outlets have [4] corrections after automated stories misreported financial data. Regulators are now [5] whether machine-written copy should carry a label. Some editors believe transparency will [6] public trust; others fear that readers will [7] any article marked as machine-generated. What is rarely disputed is that the boundary between human and algorithmic reporting will [8] to blur. The more pressing question is who should [9] responsibility when a story turns out to be wrong. Newsrooms that have [10] the transition smoothly tend to share one habit: a human editor reviews every machine draft before publication.",
    wordBank: [
      { label: "A", word: "adopting", pos: "v-ing", meaning: "采用" },
      { label: "B", word: "aimed", pos: "v-ed", meaning: "瞄准" },
      { label: "C", word: "bear", pos: "v.", meaning: "承担" },
      { label: "D", word: "concentrate", pos: "v.", meaning: "集中" },
      { label: "E", word: "continue", pos: "v.", meaning: "继续" },
      { label: "F", word: "dismiss", pos: "v.", meaning: "忽视；驳回" },
      { label: "G", word: "handled", pos: "v-ed", meaning: "处理" },
      { label: "H", word: "issued", pos: "v-ed", meaning: "发布" },
      { label: "I", word: "modify", pos: "v.", meaning: "修改" },
      { label: "J", word: "preserve", pos: "v.", meaning: "维护；保持" },
      { label: "K", word: "pull", pos: "v.", meaning: "提取；拉" },
      { label: "L", word: "questioning", pos: "v-ing", meaning: "质疑" },
      { label: "M", word: "rigid", pos: "adj.", meaning: "僵硬的" },
      { label: "N", word: "steady", pos: "adj.", meaning: "稳定的" },
      { label: "O", word: "yield", pos: "v.", meaning: "产生" },
    ],
    answers: [
      { index: 1, label: "A", word: "adopting", posReason: "are … + 现在分词构成进行时", explanation: "are quietly adopting 表示正悄然采用" },
      { index: 2, label: "D", word: "concentrate", posReason: "to + 动词原形，后接 on", explanation: "concentrate on investigation 指专注于调查报道" },
      { index: 3, label: "K", word: "pull", posReason: "can + 动词原形", explanation: "pull a figure from a database 指从数据库提取数字" },
      { index: 4, label: "H", word: "issued", posReason: "have + 过去分词", explanation: "issued corrections 指发布更正声明" },
      { index: 5, label: "L", word: "questioning", posReason: "are + 现在分词", explanation: "are now questioning whether… 表示正在质疑" },
      { index: 6, label: "J", word: "preserve", posReason: "will + 动词原形", explanation: "preserve public trust 指维护公众信任" },
      { index: 7, label: "F", word: "dismiss", posReason: "will + 动词原形", explanation: "dismiss any article 指一看到机器标记就不屑一顾" },
      { index: 8, label: "E", word: "continue", posReason: "will + 动词原形，后接 to blur", explanation: "continue to blur 指界限继续模糊" },
      { index: 9, label: "C", word: "bear", posReason: "should + 动词原形", explanation: "bear responsibility 是固定搭配，意为承担责任" },
      { index: 10, label: "G", word: "handled", posReason: "have + 过去分词", explanation: "handled the transition 指妥善处理转型" },
    ],
  },
  {
    id: "banked-society-1",
    title: "The Return of the Neighbourhood Shop",
    passage:
      "For decades the small neighbourhood shop seemed [1] to disappear as supermarkets expanded. Yet in many cities it has staged a quiet comeback. Owners have learned to [2] their stock to local tastes, stocking fresh bread, seasonal vegetables and the specific brands that big chains overlook. Technology has helped: a cheap payment terminal and a chat group are enough to [3] orders for delivery within a mile. Customers say the appeal is not price but familiarity — the shopkeeper who [4] their name and remembers what they bought last week. Economists are not surprised. Research on local economies has long [5] that money spent with independent traders circulates more within the community. Policy makers have begun to [6] this argument by offering small grants for shopfront renovation. Not every experiment will [7] ; some owners find the administrative paperwork impossible to [8] . Still, the trend suggests that convenience alone does not [9] consumer loyalty. What remains uncertain is whether these shops can [10] rising rents over the next decade.",
    wordBank: [
      { label: "A", word: "adapt", pos: "v.", meaning: "调整；使适应" },
      { label: "B", word: "certain", pos: "adj.", meaning: "确定的" },
      { label: "C", word: "confirmed", pos: "v-ed", meaning: "证实" },
      { label: "D", word: "endure", pos: "v.", meaning: "承受；持续" },
      { label: "E", word: "guarantee", pos: "v.", meaning: "保证" },
      { label: "F", word: "handle", pos: "v.", meaning: "处理" },
      { label: "G", word: "knows", pos: "v.", meaning: "知道；认识" },
      { label: "H", word: "succeed", pos: "v.", meaning: "成功" },
      { label: "I", word: "support", pos: "v.", meaning: "支持" },
      { label: "J", word: "survive", pos: "v.", meaning: "存活" },
      { label: "K", word: "sustainable", pos: "adj.", meaning: "可持续的" },
      { label: "L", word: "trigger", pos: "v.", meaning: "触发" },
      { label: "M", word: "verified", pos: "v-ed", meaning: "核实" },
      { label: "N", word: "widely", pos: "adv.", meaning: "广泛地" },
      { label: "O", word: "written", pos: "v-ed", meaning: "书写" },
    ],
    answers: [
      { index: 1, label: "B", word: "certain", posReason: "seemed … to disappear，需形容词作表语", explanation: "seemed certain to disappear 指看起来必定会消失" },
      { index: 2, label: "A", word: "adapt", posReason: "to + 动词原形，后接 to", explanation: "adapt their stock to local tastes 指调整库存以适应本地口味" },
      { index: 3, label: "L", word: "trigger", posReason: "to + 动词原形", explanation: "trigger orders 指触发订单" },
      { index: 4, label: "G", word: "knows", posReason: "who 从句 + 第三人称单数", explanation: "the shopkeeper who knows their name 指记得顾客名字的店主" },
      { index: 5, label: "C", word: "confirmed", posReason: "has long + 过去分词", explanation: "has long confirmed that… 指研究早已证实" },
      { index: 6, label: "I", word: "support", posReason: "to + 动词原形", explanation: "support this argument 指支持这一论点" },
      { index: 7, label: "H", word: "succeed", posReason: "will + 动词原形", explanation: "not every experiment will succeed 指并非每个试验都会成功" },
      { index: 8, label: "F", word: "handle", posReason: "to + 动词原形", explanation: "impossible to handle 指难以应付的行政文书" },
      { index: 9, label: "E", word: "guarantee", posReason: "does not + 动词原形", explanation: "does not guarantee consumer loyalty 指便利并不能保证顾客忠诚" },
      { index: 10, label: "D", word: "endure", posReason: "can + 动词原形", explanation: "endure rising rents 指承受不断上涨的租金" },
    ],
  },
];

export function pickBankedCloze(seed = Date.now()): BankedClozeQuestion {
  return (
    BANKED_CLOZE_BANK[Math.floor(seed / 1000) % BANKED_CLOZE_BANK.length] ?? BANKED_CLOZE_BANK[0]!
  );
}

// ---------------------------------------------------- 3. sentence analysis

const CLAUSE_MARKERS: {
  pattern: RegExp;
  role: string;
  explanation: string;
}[] = [
  { pattern: /^\s*although\b|^\s*though\b/i, role: "让步状语从句", explanation: "although/though 引导让步状语从句，表示「尽管」，主句通常在后" },
  { pattern: /^\s*whereas\b/i, role: "对比状语从句", explanation: "whereas 表对比，前后两句形成对照" },
  { pattern: /^\s*because\b/i, role: "原因状语从句", explanation: "because 引导原因，说明主句发生的理由" },
  { pattern: /^\s*if\b/i, role: "条件状语从句", explanation: "if 引导条件，主句结果依赖该条件成立" },
  { pattern: /^\s*when\b/i, role: "时间状语从句", explanation: "when 引导时间，交代主句发生的时间背景" },
  { pattern: /^\s*where\b/i, role: "地点状语从句", explanation: "where 引导地点或抽象情境" },
  { pattern: /^\s*which\b/i, role: "非限制性定语从句", explanation: "which 指代前面整个或部分内容，补充说明而非限定" },
  { pattern: /^\s*that\b/i, role: "定语/同位语从句", explanation: "that 引导定语从句修饰先行词，或同位语从句解释抽象名词" },
  { pattern: /^\s*who\b|^\s*whom\b/i, role: "定语从句", explanation: "who/whom 引导定语从句，修饰前面的名词（多为指人）" },
  { pattern: /^\s*whose\b/i, role: "定语从句（所属）", explanation: "whose 表示所属关系，修饰先行词" },
  { pattern: /^\s*what\b/i, role: "主语/宾语从句", explanation: "what 引导名词性从句，在句中充当主语或宾语" },
];

export type SentenceAnalysis = {
  mainClause: string;
  translation: string;
  literalTranslation: string;
  clauses: { text: string; role: string; explanation: string }[];
  keyVocab: { word: string; pos: string; meaning: string; examNote: string }[];
};

/**
 * Split a long sentence into head + modifier chunks. Heuristic: commas and
 * clause-introducing markers start a new chunk; the first chunk is treated as
 * the main clause.
 */
export function splitClauses(sentence: string): { text: string; marker: string }[] {
  const cleaned = sentence.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned
    .split(/(?<=[,;:])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return [{ text: cleaned, marker: "" }];

  // Further split on relative/clause markers that appear mid-chunk.
  const out: { text: string; marker: string }[] = [];
  for (const part of parts) {
    let current = part;
    let guard = 0;
    while (guard++ < 6) {
      const m = current.match(/\s(although|though|whereas|because|if|when|where|which|that|who|whom|whose|what)\s/i);
      if (!m || m.index === undefined || m.index < 4) break;
      const head = current.slice(0, m.index).trim();
      const tail = current.slice(m.index).trim();
      if (head) out.push({ text: head, marker: "" });
      current = tail;
    }
    out.push({ text: current, marker: current.split(/\s/)[0] ?? "" });
  }
  return out;
}

export function analyzeSentenceOffline(sentence: string, lookup: WordLookup, limit = 6): SentenceAnalysis {
  const cleaned = sentence.replace(/\s+/g, " ").trim();
  const chunks = splitClauses(cleaned);

  const clauses = chunks
    .filter((c) => c.text.length > 0)
    .map((chunk, index) => {
      const found = CLAUSE_MARKERS.find((m) => m.pattern.test(chunk.text));
      if (found) {
        return { text: chunk.text, role: found.role, explanation: found.explanation };
      }
      return index === 0
        ? { text: chunk.text, role: "主句主干", explanation: "去掉修饰成分后的核心主谓宾结构" }
        : { text: chunk.text, role: "并列/补充成分", explanation: "由标点分隔的补充信息，多为并列句或插入语" };
    });

  const mainClause = clauses[0]?.text ?? cleaned;

  // Literal gloss: word-by-word using the built-in dictionary where available.
  const seen = new Set<string>();
  const keyVocab: SentenceAnalysis["keyVocab"] = [];
  const gloss: string[] = [];

  for (const token of tokenizeWords(cleaned)) {
    const entry = lookupAny(token, lookup);
    if (entry && !seen.has(token)) {
      seen.add(token);
      if (keyVocab.length < limit) {
        keyVocab.push({
          word: entry.word,
          pos: entry.pos,
          meaning: entry.meaning,
          examNote: entry.mnemonic || entry.roots || "四六级高频词",
        });
      }
    }
    gloss.push(entry ? `${token}(${entry.meaning.split("；")[0]})` : token);
  }

  // Prefer longer / rarer words first — they are the ones worth studying.
  keyVocab.sort((a, b) => difficultyScore(b.word) - difficultyScore(a.word));

  return {
    mainClause,
    // A faithful free translation needs the model; offline we return empty and
    // let the UI show the structural breakdown instead of a fake translation.
    translation: "",
    literalTranslation: gloss.join(" "),
    clauses,
    keyVocab,
  };
}

// ------------------------------------------------- 4. confusables (edit dist)

/**
 * Find up to `limit` lookalike words for `word` using edit distance.
 * Same-first-letter words are preferred (they confuse learners most), and
 * obviously unrelated short words are excluded.
 */
export function findConfusables(
  word: string,
  candidates: WordLike[],
  lookup: WordLookup,
  limit = 3,
): Confusable[] {
  const target = word.toLowerCase();
  if (target.length < 3) return [];

  const scored: { word: string; dist: number; sameStem: boolean }[] = [];
  const seen = new Set<string>([target]);

  for (const c of candidates) {
    const cand = c.word.toLowerCase();
    if (seen.has(cand)) continue;
    if (Math.abs(cand.length - target.length) > 3) continue;
    const dist = levenshtein(target, cand);
    const maxAllowed = Math.max(1, Math.floor(target.length * 0.45));
    if (dist > maxAllowed) continue;
    seen.add(cand);
    scored.push({ word: cand, dist, sameStem: cand[0] === target[0] });
  }

  scored.sort((a, b) => {
    if (a.sameStem !== b.sameStem) return a.sameStem ? -1 : 1;
    if (a.dist !== b.dist) return a.dist - b.dist;
    return a.word.length - b.word.length;
  });

  const out: Confusable[] = [];
  for (const item of scored.slice(0, limit)) {
    const entry = lookup(item.word);
    if (!entry) continue;
    out.push({
      word: entry.word,
      meaning: entry.meaning,
      diff: `${entry.word} 与 ${target} 拼写接近，注意区分词形与词义（${entry.pos || "词性见释义"}）`,
    });
  }
  return out;
}

// ------------------------------------------------ 5. offline cloze variant

/**
 * Turn a word's own example sentence into a 4-option cloze question.
 * Distractors come from same-book, same-POS words when available, otherwise
 * from any pool — always four distinct spellings so the question is fair.
 */
export function buildClozeVariant(
  entry: WordLike,
  pool: WordLike[],
): ClozeShape | null {
  const sentence = entry.exampleEn?.trim();
  if (!sentence || sentence.length < 12) return null;

  const target = entry.word;
  const re = new RegExp(`\\b${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[a-z]{0,3}\\b`, "i");
  const match = sentence.match(re);
  if (!match) return null;

  const blanked = sentence.replace(re, "______");
  // Keep a morphological hint so the blank is solvable.
  const hint = match[0].toLowerCase() !== target.toLowerCase() ? "" : "";

  const samePos = pool.filter(
    (w) => w.word.toLowerCase() !== target.toLowerCase() && w.pos && w.pos === entry.pos,
  );
  const others = pool.filter((w) => w.word.toLowerCase() !== target.toLowerCase());
  const source = samePos.length >= 3 ? samePos : others;

  const picked: string[] = [];
  const seen = new Set<string>([target.toLowerCase()]);
  // Deterministic-ish shuffle seeded by the word so repeated calls vary little.
  const start = target.length % Math.max(1, source.length);
  for (let i = 0; i < source.length && picked.length < 3; i++) {
    const cand = source[(start + i * 7) % source.length];
    if (!cand) continue;
    const key = cand.word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(cand.word);
  }
  if (picked.length < 3) return null;

  const options = shuffleDeterministic([target, ...picked], target);

  return {
    sentence: blanked + hint,
    answer: target,
    options,
    explanation: `原句来自该词的例句，挖空处需填 ${target}${entry.pos ? `（${entry.pos}）` : ""}：${entry.meaning}。其余三项为同词书干扰词。`,
  };
}

function shuffleDeterministic(items: string[], seedWord: string): string[] {
  const out = [...items];
  let h = 0;
  for (let i = 0; i < seedWord.length; i++) h = (h * 31 + seedWord.charCodeAt(i)) % 9973;
  for (let i = out.length - 1; i > 0; i--) {
    h = (h * 1103515245 + 12345) % 2147483648;
    const j = h % (i + 1);
    const a = out[i];
    const b = out[j];
    if (a === undefined || b === undefined) continue;
    out[i] = b;
    out[j] = a;
  }
  return out;
}

// ---------------------------------------------- 6. offline word enrichment

export type EnrichedWord = {
  word: string;
  meaning: string;
  phonetic: string;
  example: string;
};

/** Fill words from the built-in dictionary; keep unknown words with a marker. */
export function enrichWordsOffline(
  words: string[],
  lookup: WordLookup,
  max = 30,
): EnrichedWord[] {
  const out: EnrichedWord[] = [];
  const seen = new Set<string>();
  for (const raw of words) {
    const word = raw.trim().toLowerCase().replace(/[^a-z'-]/g, "");
    if (!word || seen.has(word)) continue;
    seen.add(word);
    const entry = lookupAny(word, lookup);
    out.push({
      word,
      meaning: entry?.meaning ?? "待补充释义（离线模式）",
      phonetic: entry?.phoneticUS || entry?.phoneticUK || "",
      example: entry?.exampleEn ?? "",
    });
    if (out.length >= max) break;
  }
  return out;
}

/** Extract 8–20 CET words from an article by matching the dictionary. */
export function extractArticleWordsOffline(
  article: string,
  lookup: WordLookup,
  max = 20,
): EnrichedWord[] {
  const candidates = contentWords(article);
  const hits: EnrichedWord[] = [];
  const seen = new Set<string>();

  // Pass 1: words that exist in the built-in dictionary, hardest first.
  const matched = candidates
    .map((w) => ({ w, entry: lookupAny(w, lookup) }))
    .filter((x): x is { w: string; entry: WordLike } => Boolean(x.entry))
    .sort((a, b) => difficultyScore(b.w) - difficultyScore(a.w));

  for (const { entry } of matched) {
    const lemma = entry.word.toLowerCase();
    if (seen.has(lemma)) continue;
    seen.add(lemma);
    hits.push({
      word: entry.word,
      meaning: entry.meaning,
      phonetic: entry.phoneticUS || entry.phoneticUK || "",
      example: entry.exampleEn ?? "",
    });
    if (hits.length >= max) break;
  }

  // Pass 2: fall back to the longest remaining words so the learner still gets
  // a usable list when the dictionary misses everything.
  if (hits.length < 8) {
    const rest = candidates
      .filter((w) => !seen.has(w) && !baseForms(w).some((f) => seen.has(f)) && w.length >= 6)
      .sort((a, b) => b.length - a.length);
    for (const w of rest) {
      if (hits.length >= Math.min(8, max)) break;
      seen.add(w);
      hits.push({ word: w, meaning: "待补充释义（离线模式）", phonetic: "", example: "" });
    }
  }

  return hits;
}
