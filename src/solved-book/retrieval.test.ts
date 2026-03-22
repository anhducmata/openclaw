import { describe, expect, test } from "vitest";
import { buildIndex, cosineSimilarity, findSimilarEntry } from "./retrieval.js";
import type { SolvedBookEntry } from "./types.js";

function makeEntry(id: string, description: string): SolvedBookEntry {
  return {
    task_id: id,
    task_description: description,
    attempts: [
      {
        attempt_no: 1,
        action_chain: "cmd",
        result: "SUCCESS",
        agent_reflection: "ok",
        timestamp: "2026-03-22T09:00:00Z",
        duration_seconds: 1,
      },
    ],
    final_solution_optimized: { steps: ["Do the thing"] },
    reward_score: 1.0,
    metadata: { timestamp: "2026-03-22T09:01:00Z" },
  };
}

/** Deterministic "embedding": one-hot by string hash. */
function deterministicEmbed(dim = 8): (text: string) => Promise<number[]> {
  return async (text: string) => {
    const vec = Array.from<number>({ length: dim }).fill(0);
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    }
    vec[hash % dim] = 1;
    return vec;
  };
}

describe("cosineSimilarity", () => {
  test("identical vectors return 1", () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1);
  });

  test("orthogonal vectors return 0", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
  });

  test("opposite vectors return -1", () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
  });

  test("zero vector returns 0", () => {
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
  });

  test("empty vectors return 0", () => {
    expect(cosineSimilarity([], [])).toBe(0);
  });

  test("mismatched lengths return 0", () => {
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0);
  });
});

describe("buildIndex", () => {
  test("builds index with one embedding per entry", async () => {
    const entries = [makeEntry("t1", "foo"), makeEntry("t2", "bar")];
    const embedFn = deterministicEmbed();
    const index = await buildIndex(entries, embedFn);
    expect(index).toHaveLength(2);
    expect(index[0].entry.task_id).toBe("t1");
    expect(index[0].embedding).toHaveLength(8);
  });
});

describe("findSimilarEntry", () => {
  test("returns null for empty index", async () => {
    const embedFn = deterministicEmbed();
    const result = await findSimilarEntry("some task", [], embedFn);
    expect(result).toBeNull();
  });

  test("returns best match above threshold", async () => {
    const identical = "install docker on ubuntu";
    const entries = [
      makeEntry("t-docker", identical),
      makeEntry("t-other", "setup python environment"),
    ];
    // Use identity embedding (same text → same vector → similarity 1.0).
    const embedFn = async (text: string): Promise<number[]> => {
      // Simple TF vector over unique characters (ASCII only; no emoji in test strings).
      const chars = Array.from(new Set(Array.from(identical).concat(Array.from(text))));
      return chars.map((c) => (text.includes(c) ? 1 : 0));
    };
    const index = await buildIndex(entries, embedFn);
    const result = await findSimilarEntry(identical, index, embedFn, 0.85);
    expect(result?.task_id).toBe("t-docker");
  });

  test("returns null when best match is below threshold", async () => {
    // With orthogonal one-hot embeddings, similarity is 0 < 0.85.
    const result = await findSimilarEntry(
      "completely different query xyz",
      [
        { entry: makeEntry("t1", "foo"), embedding: [1, 0, 0, 0, 0, 0, 0, 0] },
        { entry: makeEntry("t2", "bar"), embedding: [1, 0, 0, 0, 0, 0, 0, 0] },
      ],
      async () => [0, 1, 0, 0, 0, 0, 0, 0],
      0.85,
    );
    expect(result).toBeNull();
  });
});
