import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SOLVED_BOOK_ENTRY_WRITTEN, SolvedBookEmitter, solvedBookEvents } from "./emitter.js";
import type { FinalSolution, TaskContext } from "./types.js";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "solved-book-test-"));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const FINAL_SOLUTION: FinalSolution = {
  steps: ["Step 1: do thing", "Step 2: verify"],
  critical_note: "Important caveat",
};

const CONTEXT: TaskContext = {
  os: "Ubuntu 22.04",
  tools_used: ["docker"],
  initial_state: "Clean OS",
};

describe("SolvedBookEmitter", () => {
  test("startTask returns a TaskSession", () => {
    const emitter = new SolvedBookEmitter({ storagePath: tmpDir });
    const session = emitter.startTask("task_001", "Test task", CONTEXT);
    expect(session).toBeDefined();
  });

  test("finalize writes a JSONL line to the expected file", async () => {
    const emitter = new SolvedBookEmitter({ storagePath: tmpDir });
    const session = emitter.startTask("task_write_001", "Write test task", CONTEXT);

    session.recordAttempt({
      action_chain: "run some command",
      result: "SUCCESS",
      observation: "It worked",
      agent_reflection: "Command succeeded on first try.",
      duration_seconds: 5,
    });

    await session.finalize(FINAL_SOLUTION, 1.0);

    const files = await fs.readdir(tmpDir);
    expect(files.length).toBe(1);
    expect(files[0]).toMatch(/^solved_book_\d{4}-\d{2}-\d{2}\.jsonl$/);

    const content = await fs.readFile(path.join(tmpDir, files[0]), "utf8");
    const lines = content.trim().split("\n");
    expect(lines).toHaveLength(1);

    const entry = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(entry.task_id).toBe("task_write_001");
    expect(entry.reward_score).toBe(1.0);
  });

  test("finalize appends multiple entries to the same daily file", async () => {
    const emitter = new SolvedBookEmitter({ storagePath: tmpDir });

    for (let i = 1; i <= 3; i++) {
      const session = emitter.startTask(`task_multi_${i}`, `Task ${i}`);
      session.recordAttempt({
        action_chain: `command ${i}`,
        result: "SUCCESS",
        agent_reflection: `Reflection ${i}`,
        duration_seconds: i,
      });
      await session.finalize(FINAL_SOLUTION, 0.7);
    }

    const files = await fs.readdir(tmpDir);
    expect(files.length).toBe(1);

    const content = await fs.readFile(path.join(tmpDir, files[0]), "utf8");
    const lines = content.trim().split("\n");
    expect(lines).toHaveLength(3);
  });

  test("finalize emits solved-book:entry-written event", async () => {
    const emitter = new SolvedBookEmitter({ storagePath: tmpDir });
    const session = emitter.startTask("task_event_001", "Event test task");
    session.recordAttempt({
      action_chain: "cmd",
      result: "SUCCESS",
      agent_reflection: "OK",
      duration_seconds: 1,
    });

    const events: unknown[] = [];
    const listener = (entry: unknown) => events.push(entry);
    solvedBookEvents.on(SOLVED_BOOK_ENTRY_WRITTEN, listener);

    try {
      await session.finalize(FINAL_SOLUTION, 1.0);
    } finally {
      solvedBookEvents.off(SOLVED_BOOK_ENTRY_WRITTEN, listener);
    }

    expect(events).toHaveLength(1);
    expect((events[0] as Record<string, unknown>).task_id).toBe("task_event_001");
  });

  test("auto-increments attempt_no", async () => {
    const emitter = new SolvedBookEmitter({ storagePath: tmpDir });
    const session = emitter.startTask("task_seq_001", "Sequence test");

    session.recordAttempt({
      action_chain: "cmd1",
      result: "FAILED",
      error_log: "err",
      agent_reflection: "Failed",
      duration_seconds: 2,
    });
    session.recordAttempt({
      action_chain: "cmd2",
      result: "SUCCESS",
      agent_reflection: "Succeeded",
      duration_seconds: 3,
    });

    await session.finalize(FINAL_SOLUTION, 0.7);

    const files = await fs.readdir(tmpDir);
    const content = await fs.readFile(path.join(tmpDir, files[0]), "utf8");
    const entry = JSON.parse(content.trim()) as Record<string, unknown>;
    const attempts = entry.attempts as Array<Record<string, unknown>>;
    expect(attempts[0].attempt_no).toBe(1);
    expect(attempts[1].attempt_no).toBe(2);
  });

  test("finalize with auto generates solution via llmClient", async () => {
    const emitter = new SolvedBookEmitter({ storagePath: tmpDir });
    const session = emitter.startTask("task_auto_001", "Auto solution task");
    session.recordAttempt({
      action_chain: "docker install",
      result: "SUCCESS",
      agent_reflection: "It worked",
      duration_seconds: 10,
    });

    const llmClient = {
      complete: vi.fn(async () => JSON.stringify({ steps: ["Step 1: run docker install"] })),
    };

    await session.finalize("auto", 1.0, { llmClient });

    expect(llmClient.complete).toHaveBeenCalledOnce();

    const files = await fs.readdir(tmpDir);
    const content = await fs.readFile(path.join(tmpDir, files[0]), "utf8");
    const entry = JSON.parse(content.trim()) as Record<string, unknown>;
    const sol = entry.final_solution_optimized as Record<string, unknown>;
    expect(sol.steps).toEqual(["Step 1: run docker install"]);
  });

  test("finalize with auto throws when llmClient not provided", async () => {
    const emitter = new SolvedBookEmitter({ storagePath: tmpDir });
    const session = emitter.startTask("task_auto_fail", "No client");
    session.recordAttempt({
      action_chain: "cmd",
      result: "SUCCESS",
      agent_reflection: "ok",
      duration_seconds: 1,
    });
    await expect(session.finalize("auto", 1.0)).rejects.toThrow("llmClient");
  });
});
