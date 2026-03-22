export type {
  Attempt,
  AttemptResult,
  FinalSolution,
  SolvedBookEntry,
  SolvedBookIndex,
  SolvedBookIndexEntry,
  SolvedBookMetadata,
  TaskContext,
} from "./types.js";

export { SolvedBookValidationError, validateSolvedBookEntry } from "./validator.js";

export {
  SOLVED_BOOK_ENTRY_WRITTEN,
  SolvedBookEmitter,
  TaskSession,
  solvedBookEvents,
} from "./emitter.js";
export type { S3Config, SolvedBookEmitterOptions } from "./emitter.js";

export { generateFinalSolution } from "./reviewer.js";
export type { LLMClient } from "./reviewer.js";

export { buildIndex, cosineSimilarity, findSimilarEntry } from "./retrieval.js";

export { injectSolvedBookHint } from "./prompt-injection.js";
