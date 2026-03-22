import type { SolvedBookEntry, SolvedBookIndex } from "./types.js";

/** Compute cosine similarity between two equal-length numeric vectors. */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Find the solved-book entry whose task description embedding is most similar
 * to `taskDescription`, above the given `threshold`.
 *
 * NOTE: `index` must already be built via `buildIndex()`. Embeddings in the
 * index are compared against a fresh embedding of `taskDescription`.
 *
 * @param taskDescription - The natural-language description to search for.
 * @param index - In-memory index of `{ entry, embedding }` pairs.
 * @param embedFn - Function that returns an embedding vector for a text string.
 *   Replace with a real provider (e.g. OpenAI `text-embedding-3-small`) for production.
 * @param threshold - Minimum cosine similarity required (default: 0.85).
 * @returns The best-matching entry, or `null` if none exceed the threshold.
 */
export async function findSimilarEntry(
  taskDescription: string,
  index: SolvedBookIndex,
  // NOTE: replace with a real embedding provider for production use.
  embedFn: (text: string) => Promise<number[]>,
  threshold = 0.85,
): Promise<SolvedBookEntry | null> {
  if (index.length === 0) {
    return null;
  }

  const queryEmbedding = await embedFn(taskDescription);

  let bestScore = -Infinity;
  let bestEntry: SolvedBookEntry | null = null;

  for (const item of index) {
    const score = cosineSimilarity(queryEmbedding, item.embedding);
    if (score > bestScore) {
      bestScore = score;
      bestEntry = item.entry;
    }
  }

  return bestScore >= threshold ? bestEntry : null;
}

/**
 * Build an in-memory `SolvedBookIndex` from an array of entries.
 *
 * @param entries - The solved-book entries to index.
 * @param embedFn - Async function that returns a numeric embedding vector for a text string.
 *   NOTE: replace with a real embedding provider (e.g. OpenAI `text-embedding-3-small`,
 *   local Llama, etc.) for production use.
 */
export async function buildIndex(
  entries: SolvedBookEntry[],
  // NOTE: replace with a real embedding provider for production use.
  embedFn: (text: string) => Promise<number[]>,
): Promise<SolvedBookIndex> {
  const index: SolvedBookIndex = [];
  for (const entry of entries) {
    const embedding = await embedFn(entry.task_description);
    index.push({ entry, embedding });
  }
  return index;
}
