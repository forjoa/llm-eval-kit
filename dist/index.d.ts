export interface Case<I = string> {
    id: string;
    input: I;
    /** Whatever the grader needs: expected answer, required keywords, a rubric… */
    expected?: unknown;
    tags?: string[];
}
export interface Grade {
    pass: boolean;
    score: number;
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
    byTag: Record<string, {
        passRate: number;
        n: number;
    }>;
    p50Ms: number;
    p95Ms: number;
}
export declare const exactMatch: Grader<string>;
/** Passes when every expected keyword appears; score is the fraction found. */
export declare const includesAll: Grader<string>;
export declare const matchesRegex: Grader<string>;
/**
 * LLM-as-judge: `judge` gets a prompt and must return text containing a JSON object
 * {"score": 0-1, "reason": "..."}; pass when score >= threshold.
 */
export declare const llmJudge: (judge: (prompt: string) => Promise<string>, rubric: string, threshold?: number) => Grader<string>;
/** All graders must pass; score is the mean. */
export declare const all: <O>(...graders: Grader<O>[]) => Grader<O>;
export declare function runEval<I, O>(cases: Case<I>[], task: (input: I, c: Case<I>) => Promise<O>, grader: Grader<O>, { concurrency, now }?: {
    concurrency?: number | undefined;
    now?: (() => number) | undefined;
}): Promise<Report>;
export interface Comparison {
    regressions: string[];
    fixes: string[];
    passRateDelta: number;
}
/** Case-level diff against a baseline report: what broke, what got fixed. */
export declare function compare(baseline: Report, current: Report): Comparison;
export declare function formatReport(r: Report, cmp?: Comparison): string;
