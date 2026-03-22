import type { Attempt, FinalSolution, SolvedBookEntry, SolvedBookMetadata } from "./types.js";

/** Thrown when a solved-book entry fails schema validation. */
export class SolvedBookValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SolvedBookValidationError";
  }
}

function assertNonEmptyString(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new SolvedBookValidationError(`"${field}" must be a non-empty string`);
  }
}

function assertISO8601(value: unknown, field: string): asserts value is string {
  assertNonEmptyString(value, field);
  // Date constructor accepts ISO 8601; NaN signals an invalid date.
  if (Number.isNaN(new Date(value).getTime())) {
    throw new SolvedBookValidationError(`"${field}" must be a valid ISO 8601 date string`);
  }
}

function validateAttempt(attempt: unknown, index: number): Attempt {
  if (typeof attempt !== "object" || attempt === null) {
    throw new SolvedBookValidationError(`attempts[${index}] must be an object`);
  }
  const a = attempt as Record<string, unknown>;

  if (typeof a.attempt_no !== "number" || !Number.isInteger(a.attempt_no) || a.attempt_no < 1) {
    throw new SolvedBookValidationError(`attempts[${index}].attempt_no must be a positive integer`);
  }
  assertNonEmptyString(a.action_chain, `attempts[${index}].action_chain`);

  if (a.result !== "SUCCESS" && a.result !== "FAILED") {
    throw new SolvedBookValidationError(`attempts[${index}].result must be "SUCCESS" or "FAILED"`);
  }
  assertNonEmptyString(a.agent_reflection, `attempts[${index}].agent_reflection`);
  assertISO8601(a.timestamp, `attempts[${index}].timestamp`);

  if (typeof a.duration_seconds !== "number" || a.duration_seconds < 0) {
    throw new SolvedBookValidationError(
      `attempts[${index}].duration_seconds must be a non-negative number`,
    );
  }

  return a as unknown as Attempt;
}

function validateFinalSolution(value: unknown): FinalSolution {
  if (typeof value !== "object" || value === null) {
    throw new SolvedBookValidationError(`"final_solution_optimized" must be an object`);
  }
  const fs = value as Record<string, unknown>;

  if (!Array.isArray(fs.steps) || fs.steps.length === 0) {
    throw new SolvedBookValidationError(
      `"final_solution_optimized.steps" must be a non-empty array`,
    );
  }
  for (let i = 0; i < fs.steps.length; i++) {
    if (typeof fs.steps[i] !== "string") {
      throw new SolvedBookValidationError(
        `"final_solution_optimized.steps[${i}]" must be a string`,
      );
    }
  }
  if (fs.critical_note !== undefined && typeof fs.critical_note !== "string") {
    throw new SolvedBookValidationError(
      `"final_solution_optimized.critical_note" must be a string`,
    );
  }

  return fs as unknown as FinalSolution;
}

function validateMetadata(value: unknown): SolvedBookMetadata {
  if (typeof value !== "object" || value === null) {
    throw new SolvedBookValidationError(`"metadata" must be an object`);
  }
  const m = value as Record<string, unknown>;
  assertISO8601(m.timestamp, "metadata.timestamp");
  return m as unknown as SolvedBookMetadata;
}

/**
 * Validates a raw unknown value against the SolvedBookEntry schema.
 * Throws a `SolvedBookValidationError` with a descriptive message on failure.
 */
export function validateSolvedBookEntry(entry: unknown): SolvedBookEntry {
  if (typeof entry !== "object" || entry === null) {
    throw new SolvedBookValidationError("entry must be a non-null object");
  }

  const e = entry as Record<string, unknown>;

  assertNonEmptyString(e.task_id, "task_id");
  assertNonEmptyString(e.task_description, "task_description");

  if (!Array.isArray(e.attempts) || e.attempts.length === 0) {
    throw new SolvedBookValidationError(`"attempts" must be a non-empty array`);
  }
  const attempts = e.attempts.map((a, i) => validateAttempt(a, i));

  const finalSolution = validateFinalSolution(e.final_solution_optimized);

  if (typeof e.reward_score !== "number" || e.reward_score < 0 || e.reward_score > 1) {
    throw new SolvedBookValidationError(`"reward_score" must be a number between 0 and 1`);
  }

  const metadata = validateMetadata(e.metadata);

  return {
    task_id: e.task_id,
    task_description: e.task_description,
    context: e.context as SolvedBookEntry["context"],
    attempts,
    final_solution_optimized: finalSolution,
    reward_score: e.reward_score,
    metadata,
  };
}
