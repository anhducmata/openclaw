import { describe, expect, test } from "vitest";
import { injectSolvedBookHint } from "./prompt-injection.js";
import type { SolvedBookEntry } from "./types.js";

function makeEntry(): SolvedBookEntry {
  return {
    task_id: "task_inject_001",
    task_description: "Install Docker on Ubuntu 22.04",
    attempts: [
      {
        attempt_no: 1,
        action_chain: "curl | gpg && apt-get install docker-ce",
        result: "SUCCESS",
        agent_reflection: "Worked first time.",
        timestamp: "2026-03-22T09:00:00Z",
        duration_seconds: 10,
      },
    ],
    final_solution_optimized: {
      steps: ["Step 1: Add GPG key", "Step 2: apt-get install docker-ce"],
      critical_note: "Must create /etc/apt/keyrings first.",
    },
    reward_score: 1.0,
    metadata: { timestamp: "2026-03-22T09:01:00Z" },
  };
}

describe("injectSolvedBookHint", () => {
  test("returns basePrompt unchanged when match is null", () => {
    const base = "Do the task.";
    expect(injectSolvedBookHint(base, null)).toBe(base);
  });

  test("prepends solved-book reference block when match provided", () => {
    const base = "Do the task.";
    const result = injectSolvedBookHint(base, makeEntry());
    expect(result).toContain("Solved-Book Reference");
    expect(result).toContain("Install Docker on Ubuntu 22.04");
    expect(result).toContain("Step 1: Add GPG key");
    expect(result).toContain("Must create /etc/apt/keyrings first.");
    expect(result.endsWith(base)).toBe(true);
  });

  test("includes reward score in injected block", () => {
    const result = injectSolvedBookHint("prompt", makeEntry());
    expect(result).toContain("Reward score: 1");
  });

  test("respects custom threshold in header", () => {
    const result = injectSolvedBookHint("prompt", makeEntry(), 0.9);
    expect(result).toContain("similarity ≥ 0.9");
  });

  test("handles entry with no critical_note", () => {
    const entry = makeEntry();
    delete entry.final_solution_optimized.critical_note;
    const result = injectSolvedBookHint("prompt", entry);
    expect(result).not.toContain("Note:");
  });
});
