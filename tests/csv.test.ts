import { describe, expect, it } from "vitest";
import { parseWordList, toCsv } from "../src/lib/csv";

describe("parseWordList", () => {
  it("parses CSV with a header row", () => {
    const result = parseWordList(
      "word,meaning,example\nabandon,放弃,They abandoned the ship.\nbenefit,益处,Regular exercise has many benefits.",
    );
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({
      word: "abandon",
      meaning: "放弃",
      example: "They abandoned the ship.",
      phonetic: undefined,
    });
  });

  it("parses plain text 'word 释义' lines", () => {
    const result = parseWordList("abandon 放弃\nbenefit 益处\n");
    expect(result.rows.map((r) => r.word)).toEqual(["abandon", "benefit"]);
    expect(result.rows[0]?.meaning).toBe("放弃");
  });

  it("handles quoted commas inside CSV fields", () => {
    const result = parseWordList('word,meaning\nabandon,"放弃, 抛弃"');
    expect(result.rows[0]?.meaning).toBe("放弃, 抛弃");
  });

  it("de-duplicates words case-insensitively and skips invalid rows", () => {
    const result = parseWordList("Abandon,放弃\nabandon,抛弃\n123,数字\nlonely");
    expect(result.rows).toHaveLength(1);
    expect(result.duplicates).toBe(1);
    expect(result.skipped).toHaveLength(2);
  });

  it("ignores comments and blank lines", () => {
    const result = parseWordList("# comment\n\nabandon,放弃\n");
    expect(result.rows).toHaveLength(1);
  });

  it("round-trips through toCsv", () => {
    const csv = toCsv([{ word: "abandon", meaning: "放弃", example: "a, b" }]);
    const parsed = parseWordList(csv);
    expect(parsed.rows[0]).toEqual({
      word: "abandon",
      meaning: "放弃",
      example: "a, b",
      phonetic: undefined,
    });
  });
});
