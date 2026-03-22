/**
 * Canonical TypeScript types for the Solved-Book JSONL schema.
 *
 * Each entry captures a full Agent task execution: the attempt chain,
 * agent reflections, final optimized solution, and reward score.
 * Entries are written as JSONL (one JSON object per line) for use in
 * RAG retrieval, SFT training, and DPO/RLHF pipelines.
 */

/** The outcome of a single attempt. */
export type AttemptResult = "SUCCESS" | "FAILED";

/** One attempt in the action chain for a task. */
export type Attempt = {
  attempt_no: number;
  action_chain: string;
  result: AttemptResult;
  /** Present on failed attempts. */
  error_log?: string;
  /** Present on successful attempts. */
  observation?: string;
  agent_reflection: string;
  /** ISO 8601 timestamp for when the attempt was recorded. */
  timestamp: string;
  duration_seconds: number;
};

/** The final distilled solution derived from all attempts. */
export type FinalSolution = {
  /** Ordered canonical steps to reproduce the solution. */
  steps: string[];
  /** An important caveat or prerequisite to highlight. */
  critical_note?: string;
};

/** Contextual metadata captured at task start. */
export type TaskContext = {
  os?: string;
  tools_used?: string[];
  initial_state?: string;
  [key: string]: unknown;
};

/** Per-entry metadata. */
export type SolvedBookMetadata = {
  /** ISO 8601 timestamp when the entry was finalized. */
  timestamp: string;
  total_thinking_time_seconds?: number;
  token_usage?: number;
};

/**
 * A single Solved-Book entry.
 *
 * Reward score semantics:
 *   1.0 — success on the first attempt
 *   0.7 — success after retries
 *   0.0 — complete failure (no successful attempt)
 */
export type SolvedBookEntry = {
  task_id: string;
  task_description: string;
  context?: TaskContext;
  attempts: Attempt[];
  final_solution_optimized: FinalSolution;
  /** Number in [0, 1] encoding how well the task was solved. */
  reward_score: number;
  metadata: SolvedBookMetadata;
};

/**
 * An in-memory index entry pairing a solved-book entry with its embedding.
 * Used by the retrieval helper for cosine-similarity lookup.
 */
export type SolvedBookIndexEntry = {
  entry: SolvedBookEntry;
  embedding: number[];
};

/** The full in-memory index. */
export type SolvedBookIndex = SolvedBookIndexEntry[];
