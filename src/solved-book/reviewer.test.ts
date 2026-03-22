import { describe, expect, test, vi } from "vitest";
import { generateFinalSolution } from "./reviewer.js";
import type { Attempt } from "./types.js";

const ATTEMPTS: Attempt[] = [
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
];

describe("generateFinalSolution", () => {
  test("parses valid JSON response from LLM", async () => {
    const llm = {
      complete: vi.fn(async () =>
        JSON.stringify({
          steps: ["Step 1: Add GPG key", "Step 2: Install Docker"],
          critical_note: "Create /etc/apt/keyrings first.",
        }),
      ),
    };
    const result = await generateFinalSolution(ATTEMPTS, "Install Docker", llm);
    expect(result.steps).toEqual(["Step 1: Add GPG key", "Step 2: Install Docker"]);
    expect(result.critical_note).toBe("Create /etc/apt/keyrings first.");
  });

  test("strips markdown code fences from LLM response", async () => {
    const llm = {
      complete: vi.fn(
        async () => "```json\n" + JSON.stringify({ steps: ["Step 1: only step"] }) + "\n```",
      ),
    };
    const result = await generateFinalSolution(ATTEMPTS, "Task", llm);
    expect(result.steps).toEqual(["Step 1: only step"]);
  });

  test("falls back to last successful action_chain on parse failure", async () => {
    const llm = {
      complete: vi.fn(async () => "not valid json at all"),
    };
    const result = await generateFinalSolution(ATTEMPTS, "Install Docker", llm);
    expect(result.steps).toHaveLength(1);
    // Should fall back to the successful attempt's action_chain.
    expect(result.steps[0]).toBe("curl ... | sudo gpg --dearmor ...");
  });

  test("falls back gracefully when LLM throws", async () => {
    const llm = {
      complete: vi.fn(async () => {
        throw new Error("LLM unavailable");
      }),
    };
    const result = await generateFinalSolution(ATTEMPTS, "Install Docker", llm);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]).toBe("curl ... | sudo gpg --dearmor ...");
  });

  test("uses task description as fallback when no successful attempt exists", async () => {
    const failedAttempts: Attempt[] = [
      {
        attempt_no: 1,
        action_chain: "bad command",
        result: "FAILED",
        agent_reflection: "Failed.",
        timestamp: "2026-03-22T09:48:00Z",
        duration_seconds: 5,
      },
    ];
    const llm = { complete: vi.fn(async () => "bad json") };
    const result = await generateFinalSolution(failedAttempts, "My Task Description", llm);
    expect(result.steps[0]).toBe("bad command");
  });
});
