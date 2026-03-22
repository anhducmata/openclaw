import type { Attempt, FinalSolution } from "./types.js";

/** A minimal LLM client interface used by the reviewer. */
export type LLMClient = {
  complete(prompt: string): Promise<string>;
};

/**
 * Constructs a prompt asking the LLM to distil the successful attempt chain
 * into a canonical numbered-step solution with an optional `critical_note`.
 */
function buildReviewerPrompt(attempts: Attempt[], taskDescription: string): string {
  const lines: string[] = [
    `You are a technical documentation assistant.`,
    ``,
    `Task: ${taskDescription}`,
    ``,
    `The following attempts were made to complete the task:`,
    ``,
  ];

  for (const attempt of attempts) {
    lines.push(
      `Attempt ${attempt.attempt_no} [${attempt.result}]:`,
      `  Action: ${attempt.action_chain}`,
    );
    if (attempt.result === "FAILED" && attempt.error_log) {
      lines.push(`  Error: ${attempt.error_log}`);
    }
    if (attempt.result === "SUCCESS" && attempt.observation) {
      lines.push(`  Observation: ${attempt.observation}`);
    }
    lines.push(`  Reflection: ${attempt.agent_reflection}`, ``);
  }

  lines.push(
    `Based on the above, produce a concise canonical solution as JSON with this shape:`,
    `{`,
    `  "steps": ["Step 1: ...", "Step 2: ...", ...],`,
    `  "critical_note": "..." (optional — omit key if not needed)`,
    `}`,
    ``,
    `Output ONLY valid JSON. No markdown fences, no extra text.`,
  );

  return lines.join("\n");
}

/**
 * Parses the LLM response into a `FinalSolution`.
 * Returns `null` if parsing fails so the caller can apply a fallback.
 */
function parseLLMResponse(raw: string): FinalSolution | null {
  // Strip markdown code fences if the model wrapped the JSON.
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !Array.isArray((parsed as Record<string, unknown>).steps)
    ) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const steps = (obj.steps as unknown[]).filter((s): s is string => typeof s === "string");
    if (steps.length === 0) {
      return null;
    }
    const critical_note =
      typeof obj.critical_note === "string" && obj.critical_note.trim()
        ? obj.critical_note
        : undefined;
    return { steps, critical_note };
  } catch {
    return null;
  }
}

/**
 * Generates a `FinalSolution` by asking an LLM to summarise the attempt chain.
 *
 * Falls back to a minimal auto-generated solution if the LLM response cannot
 * be parsed — using the last successful `action_chain` as the single step.
 *
 * Intended to be called from `TaskSession.finalize()` when `finalSolution === 'auto'`.
 */
export async function generateFinalSolution(
  attempts: Attempt[],
  taskDescription: string,
  // NOTE: replace `llmClient` with a real embedding/completion provider such as
  // OpenAI `gpt-4o`, a local Llama, etc. for production use.
  llmClient: LLMClient,
): Promise<FinalSolution> {
  const prompt = buildReviewerPrompt(attempts, taskDescription);

  let rawResponse = "";
  try {
    rawResponse = await llmClient.complete(prompt);
  } catch {
    // LLM call failed — use fallback below.
  }

  const parsed = rawResponse ? parseLLMResponse(rawResponse) : null;
  if (parsed) {
    return parsed;
  }

  // Fallback: use the last successful action_chain as the single step.
  const lastSuccess = attempts.toReversed().find((a) => a.result === "SUCCESS");
  const fallbackStep =
    lastSuccess?.action_chain ?? attempts[attempts.length - 1]?.action_chain ?? taskDescription;
  return { steps: [fallbackStep] };
}
