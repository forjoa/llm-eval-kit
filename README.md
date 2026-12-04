# llm-eval-kit

[![CI](https://github.com/forjoa/llm-eval-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/forjoa/llm-eval-kit/actions/workflows/ci.yml)

A tiny, dependency-free **eval harness for LLM apps**: run golden cases against your prompt/agent, grade them, and see
exactly what regressed before you ship a prompt or model change.

## Install

```bash
npm i github:forjoa/llm-eval-kit
```

Ships compiled ESM with type declarations (`dist/`), so it works in plain Node 18+ as well as Vite, Next.js,
Expo/Metro and Bun. No install scripts run. Try it in the [playground](https://llm-toolkit-playground.vercel.app).

```ts
import { all, compare, formatReport, includesAll, llmJudge, runEval } from "llm-eval-kit";

const grader = all(includesAll, llmJudge(callClaude, "Accurate, cites the policy, no invented numbers"));
const report = await runEval(cases, (q) => myAgent(q), grader, { concurrency: 8 });

console.log(formatReport(report, compare(baselineReport, report)));
// pass 92.0% · mean score 0.88 · p50 840 ms · p95 2100 ms
//   billing: 85.7% (n=7)
//   ✗ refund-eu: missing: 14 days
// vs baseline: -4.0%
//   regressions: refund-eu
```

- **Graders:** `exactMatch` (case/accent-insensitive), `includesAll` (partial score + what's missing), `matchesRegex`,
  `llmJudge` (rubric → `{score, reason}`, provider-agnostic), and `all(...)` to combine them
- **Runner:** bounded concurrency, per-case latency (p50/p95), errors recorded as failed cases instead of aborting the run,
  pass rate per tag
- **Regression diff:** case-level `compare(baseline, current)` lists regressions and fixes, not just a changed average
- Report is plain JSON: save it as the next baseline, or fail CI when `regressions.length > 0`

TypeScript, zero dependencies, Vitest. MIT.
