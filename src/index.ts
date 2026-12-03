export interface Case<I = string> {
  id: string;
  input: I;
  /** Whatever the grader needs: expected answer, required keywords, a rubric… */
  expected?: unknown;
  tags?: string[];
}

export interface Grade {
  pass: boolean;
  score: number; // 0..1
  reason?: string;
}

export type Grader<O> = (output: O, c: Case<any>) => Grade | Promise<Grade>;

export interface CaseResult {
  id: string;
  pass: boolean;
  score: number;
  reason?: string;
  ms: number;
  error?: string;
  tags: string[];
}

export interface Report {
  results: CaseResult[];
  passRate: number;
  meanScore: number;
  byTag: Record<string, { passRate: number; n: number }>;
  p50Ms: number;
  p95Ms: number;
}

// ---------- graders ----------
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

export const exactMatch: Grader<string> = (o, c) => {
  const pass = norm(o) === norm(String(c.expected));
  return { pass, score: pass ? 1 : 0 };
};

/** Passes when every expected keyword appears; score is the fraction found. */
export const includesAll: Grader<string> = (o, c) => {
  const words = (c.expected as string[]) ?? [];
  const missing = words.filter((w) => !norm(o).includes(norm(w)));
  const score = words.length ? 1 - missing.length / words.length : 1;
  return { pass: missing.length === 0, score, reason: missing.length ? `missing: ${missing.join(", ")}` : undefined };
};

export const matchesRegex: Grader<string> = (o, c) => {
  const pass = new RegExp(String(c.expected), "i").test(o);
  return { pass, score: pass ? 1 : 0 };
};

/**
 * LLM-as-judge: `judge` gets a prompt and must return text containing a JSON object
 * {"score": 0-1, "reason": "..."}; pass when score >= threshold.
 */
export const llmJudge =
  (judge: (prompt: string) => Promise<string>, rubric: string, threshold = 0.7): Grader<string> =>
  async (o, c) => {
    const reply = await judge(
      `Grade the RESPONSE against the RUBRIC. Reply with only JSON {"score": number 0-1, "reason": string}.\n\nRUBRIC:\n${rubric}\n\nINPUT:\n${JSON.stringify(c.input)}\n\nREFERENCE:\n${JSON.stringify(c.expected ?? null)}\n\nRESPONSE:\n${o}`,
    );
    const m = /\{[\s\S]*\}/.exec(reply);
    if (!m) return { pass: false, score: 0, reason: "judge returned no JSON" };
    const { score, reason } = JSON.parse(m[0]) as { score: number; reason?: string };
    const s = Math.max(0, Math.min(1, Number(score) || 0));
    return { pass: s >= threshold, score: s, reason };
  };

/** All graders must pass; score is the mean. */
export const all =
  <O>(...graders: Grader<O>[]): Grader<O> =>
  async (o, c) => {
    const grades = await Promise.all(graders.map((g) => g(o, c)));
    return {
      pass: grades.every((g) => g.pass),
      score: grades.reduce((s, g) => s + g.score, 0) / grades.length,
      reason: grades.map((g) => g.reason).filter(Boolean).join("; ") || undefined,
    };
  };

// ---------- runner ----------
const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
};

export async function runEval<I, O>(
  cases: Case<I>[],
  task: (input: I, c: Case<I>) => Promise<O>,
  grader: Grader<O>,
  { concurrency = 4, now = () => performance.now() } = {},
): Promise<Report> {
  const results: CaseResult[] = new Array(cases.length);
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const i = next++;
      const c = cases[i]!;
      const start = now();
      try {
        const out = await task(c.input, c);
        const ms = now() - start;
        const g = await grader(out, c);
        results[i] = { id: c.id, pass: g.pass, score: g.score, reason: g.reason, ms, tags: c.tags ?? [] };
      } catch (err) {
        results[i] = { id: c.id, pass: false, score: 0, ms: now() - start, error: (err as Error).message, tags: c.tags ?? [] };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, worker));

  const byTag: Report["byTag"] = {};
  for (const r of results) for (const t of r.tags) {
    const e = (byTag[t] ??= { passRate: 0, n: 0 });
    e.passRate = (e.passRate * e.n + (r.pass ? 1 : 0)) / (e.n + 1);
    e.n++;
  }
  const n = results.length || 1;
  return {
    results,
    passRate: results.filter((r) => r.pass).length / n,
    meanScore: results.reduce((s, r) => s + r.score, 0) / n,
    byTag,
    p50Ms: pct(results.map((r) => r.ms), 50),
    p95Ms: pct(results.map((r) => r.ms), 95),
  };
}

export interface Comparison {
  regressions: string[];
  fixes: string[];
  passRateDelta: number;
}

/** Case-level diff against a baseline report: what broke, what got fixed. */
export function compare(baseline: Report, current: Report): Comparison {
  const before = new Map(baseline.results.map((r) => [r.id, r.pass]));
  const regressions: string[] = [];
  const fixes: string[] = [];
  for (const r of current.results) {
    const was = before.get(r.id);
    if (was === true && !r.pass) regressions.push(r.id);
    if (was === false && r.pass) fixes.push(r.id);
  }
  return { regressions, fixes, passRateDelta: current.passRate - baseline.passRate };
}

export function formatReport(r: Report, cmp?: Comparison): string {
  const p = (x: number) => `${(x * 100).toFixed(1)}%`;
  const lines = [`pass ${p(r.passRate)} · mean score ${r.meanScore.toFixed(2)} · p50 ${Math.round(r.p50Ms)} ms · p95 ${Math.round(r.p95Ms)} ms`];
  for (const [t, v] of Object.entries(r.byTag)) lines.push(`  ${t}: ${p(v.passRate)} (n=${v.n})`);
  for (const f of r.results.filter((x) => !x.pass)) lines.push(`  ✗ ${f.id}: ${f.error ?? f.reason ?? "failed"}`);
  if (cmp) {
    lines.push(`vs baseline: ${cmp.passRateDelta >= 0 ? "+" : ""}${p(cmp.passRateDelta)}`);
    if (cmp.regressions.length) lines.push(`  regressions: ${cmp.regressions.join(", ")}`);
    if (cmp.fixes.length) lines.push(`  fixed: ${cmp.fixes.join(", ")}`);
  }
  return lines.join("\n");
}
