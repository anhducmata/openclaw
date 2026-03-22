import type { FinalSolution, SolvedBookEntry } from "./types.js";

/** Minimum similarity score for a match to be injected. */
const DEFAULT_THRESHOLD = 0.85;

/**
 * Format a `FinalSolution` as a readable block for prompt injection.
 */
function formatFinalSolution(solution: FinalSolution): string {
  const lines: string[] = solution.steps.map((step, i) => `  ${i + 1}. ${step}`);
  if (solution.critical_note) {
    lines.push(`  ⚠ Note: ${solution.critical_note}`);
  }
  return lines.join("\n");
}

/**
 * Prepend a solved-book reference block to `basePrompt` when a matching entry
 * is available.
 *
 * If `match` is `null` the prompt is returned unchanged.
 * If `match` is provided a formatted reference block is prepended with the
 * solved task description, reward score, and canonical steps.
 *
 * @param basePrompt - The original agent prompt.
 * @param match - A matching solved-book entry (from `findSimilarEntry`) or `null`.
 * @param threshold - The similarity threshold used to find the match (displayed
 *   in the injected header; defaults to 0.85).
 */
export function injectSolvedBookHint(
  basePrompt: string,
  match: SolvedBookEntry | null,
  threshold = DEFAULT_THRESHOLD,
): string {
  if (!match) {
    return basePrompt;
  }

  const header = [
    `## Solved-Book Reference (similarity ≥ ${threshold})`,
    `Task: ${match.task_description}`,
    `Reward score: ${match.reward_score}`,
    ``,
    `### Canonical Solution`,
    formatFinalSolution(match.final_solution_optimized),
    ``,
    `---`,
    ``,
  ].join("\n");

  return `${header}${basePrompt}`;
}
