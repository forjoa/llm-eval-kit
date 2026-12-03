import { describe, expect, it } from "vitest";
import { all, compare, exactMatch, formatReport, includesAll, llmJudge, matchesRegex, runEval, type Case } from "../src/index.js";

const cases: Case[] = [
  { id: "capital-fr", input: "Capital of France?", expected: "Paris", tags: ["geo"] },
  { id: "capital-es", input: "Capital of Spain?", expected: "Madrid", tags: ["geo"] },
  { id: "math", input: "2+2?", expected: "4", tags: ["math"] },
];
const answers: Record<string, string> = { "Capital of France?": "paris", "Capital of Spain?": "Barcelona", "2+2?": "4" };

describe("graders", () => {
  it("normalise case and accents", async () => {
    expect((await exactMatch("  MÁDRID ", { id: "x", input: "", expected: "madrid" })).pass).toBe(true);
    expect(await includesAll("Use a CRDT", { id: "x", input: "", expected: ["crdt", "merge"] })).toMatchObject({ pass: false, score: 0.5, reason: "missing: merge" });
    expect((await matchesRegex("Total: 42 €", { id: "x", input: "", expected: "\\d+ €" })).pass).toBe(true);
  });

  it("combine graders with all()", async () => {
    const g = all<string>(includesAll, matchesRegex);
    expect((await g("fine 42", { id: "x", input: "", expected: ["ok"] })).pass).toBe(false);
  });

  it("parse an LLM judge reply", async () => {
    const judge = llmJudge(async (prompt) => {
      expect(prompt).toContain("RUBRIC:\nBe polite");
      return 'Sure: {"score": 0.8, "reason": "polite"}';
    }, "Be polite");
    expect(await judge("Thanks!", { id: "x", input: "hi" })).toEqual({ pass: true, score: 0.8, reason: "polite" });
  });
});

describe("runEval", () => {
  it("scores cases, groups by tag, records errors and latency", async () => {
    let t = 0;
    const report = await runEval(
      [...cases, { id: "boom", input: "explode", tags: ["math"] }],
      async (q) => {
        t += 10;
        if (q === "explode") throw new Error("provider down");
        return answers[q]!;
      },
      exactMatch,
      { concurrency: 2, now: () => t },
    );
    expect(report.passRate).toBe(0.5);
    expect(report.byTag.geo).toEqual({ passRate: 0.5, n: 2 });
    expect(report.results.find((r) => r.id === "boom")).toMatchObject({ pass: false, error: "provider down" });
    expect(report.results.map((r) => r.id)).toEqual(["capital-fr", "capital-es", "math", "boom"]);
    expect(formatReport(report)).toContain("✗ boom: provider down");
  });

  it("compares with a baseline", async () => {
    const baseline = await runEval(cases, async (q) => answers[q]!, exactMatch);
    const current = await runEval(cases, async (q) => (q === "2+2?" ? "5" : q.includes("Spain") ? "Madrid" : "Paris"), exactMatch);
    const cmp = compare(baseline, current);
    expect(cmp).toMatchObject({ regressions: ["math"], fixes: ["capital-es"] });
    expect(formatReport(current, cmp)).toContain("regressions: math");
  });
});
