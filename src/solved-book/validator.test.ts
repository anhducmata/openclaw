import { describe, expect, test } from "vitest";
import type { SolvedBookEntry } from "./types.js";
import { SolvedBookValidationError, validateSolvedBookEntry } from "./validator.js";

function validEntry(): SolvedBookEntry {
  return {
    task_id: "task_001",
    task_description: "Install Docker on Ubuntu",
    attempts: [
      {
        attempt_no: 1,
        action_chain: "sudo apt-get install docker-ce",
        result: "FAILED",
        error_log: "EXPKEYSIG",
        agent_reflection: "Missing GPG key.",
        timestamp: "2026-03-22T09:48:00Z",
        duration_seconds: 12,
      },
      {
        attempt_no: 2,
        action_chain: "curl ... | sudo gpg --dearmor ...",
        result: "SUCCESS",
        observation: "Key added.",
        agent_reflection: "Manually adding key resolved auth.",
        timestamp: "2026-03-22T09:49:00Z",
        duration_seconds: 8,
      },
    ],
    final_solution_optimized: {
      steps: ["Step 1: Add GPG key", "Step 2: Install Docker"],
      critical_note: "Create /etc/apt/keyrings first.",
    },
    reward_score: 0.7,
    metadata: {
      timestamp: "2026-03-22T09:50:00Z",
    },
  };
}

describe("validateSolvedBookEntry", () => {
  test("accepts a valid entry", () => {
    const entry = validEntry();
    const result = validateSolvedBookEntry(entry);
    expect(result.task_id).toBe("task_001");
    expect(result.reward_score).toBe(0.7);
  });

  test("throws on non-object input", () => {
    expect(() => validateSolvedBookEntry(null)).toThrow(SolvedBookValidationError);
    expect(() => validateSolvedBookEntry("string")).toThrow(SolvedBookValidationError);
  });

  test("throws on empty task_id", () => {
    expect(() => validateSolvedBookEntry({ ...validEntry(), task_id: "" })).toThrow(
      SolvedBookValidationError,
    );
    expect(() => validateSolvedBookEntry({ ...validEntry(), task_id: "   " })).toThrow(
      SolvedBookValidationError,
    );
  });

  test("throws on empty task_description", () => {
    expect(() => validateSolvedBookEntry({ ...validEntry(), task_description: "" })).toThrow(
      SolvedBookValidationError,
    );
  });

  test("throws on empty attempts array", () => {
    expect(() => validateSolvedBookEntry({ ...validEntry(), attempts: [] })).toThrow(
      SolvedBookValidationError,
    );
  });

  test("throws on invalid attempt result", () => {
    const entry = validEntry();
    entry.attempts[0].result = "PARTIAL" as "SUCCESS";
    expect(() => validateSolvedBookEntry(entry)).toThrow(SolvedBookValidationError);
  });

  test("throws when reward_score is out of range", () => {
    expect(() => validateSolvedBookEntry({ ...validEntry(), reward_score: -0.1 })).toThrow(
      SolvedBookValidationError,
    );
    expect(() => validateSolvedBookEntry({ ...validEntry(), reward_score: 1.1 })).toThrow(
      SolvedBookValidationError,
    );
  });

  test("throws on invalid metadata.timestamp", () => {
    expect(() =>
      validateSolvedBookEntry({
        ...validEntry(),
        metadata: { timestamp: "not-a-date" },
      }),
    ).toThrow(SolvedBookValidationError);
  });

  test("throws when final_solution_optimized.steps is empty", () => {
    expect(() =>
      validateSolvedBookEntry({
        ...validEntry(),
        final_solution_optimized: { steps: [] },
      }),
    ).toThrow(SolvedBookValidationError);
  });

  test("accepts reward_score of 0 and 1", () => {
    expect(() => validateSolvedBookEntry({ ...validEntry(), reward_score: 0 })).not.toThrow();
    expect(() => validateSolvedBookEntry({ ...validEntry(), reward_score: 1 })).not.toThrow();
  });

  test("accepts entry without optional context", () => {
    const { context: _omitted, ...noCtx } = validEntry();
    expect(() => validateSolvedBookEntry(noCtx)).not.toThrow();
  });
});
