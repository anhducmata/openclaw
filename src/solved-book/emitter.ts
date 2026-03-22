import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { resolveEffectiveHomeDir } from "../infra/home-dir.js";
import type { generateFinalSolution as GenerateFinalSolutionFn } from "./reviewer.js";
import type {
  Attempt,
  FinalSolution,
  SolvedBookEntry,
  SolvedBookMetadata,
  TaskContext,
} from "./types.js";
import { validateSolvedBookEntry } from "./validator.js";

/** Optional S3-compatible storage configuration. */
export type S3Config = {
  bucket: string;
  region: string;
  prefix?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  endpoint?: string;
};

/** Options for constructing a `SolvedBookEmitter`. */
export type SolvedBookEmitterOptions = {
  /** Local directory path (may use `~` prefix). Defaults to `~/.openclaw/solved-book/`. */
  storagePath?: string;
  /** If provided, each entry is also uploaded to S3 after local write. */
  s3Config?: S3Config;
};

/** Shared EventEmitter for cross-module solved-book notifications. */
export const solvedBookEvents = new EventEmitter();

/** Event fired after an entry is successfully written. */
export const SOLVED_BOOK_ENTRY_WRITTEN = "solved-book:entry-written";

/** Pad a number to two digits. */
function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Return YYYY-MM-DD for a given Date. */
function toDateString(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * A recording session for a single task.
 * Returned by `SolvedBookEmitter.startTask()`; call `recordAttempt()` for each
 * attempt, then `finalize()` to persist the entry.
 */
export class TaskSession {
  private readonly taskId: string;
  private readonly description: string;
  private readonly context: TaskContext | undefined;
  private readonly startedAt: Date;
  private readonly attempts: Attempt[] = [];
  private readonly emitter: SolvedBookEmitter;

  constructor(
    taskId: string,
    description: string,
    context: TaskContext | undefined,
    emitter: SolvedBookEmitter,
  ) {
    this.taskId = taskId;
    this.description = description;
    this.context = context;
    this.startedAt = new Date();
    this.emitter = emitter;
  }

  /**
   * Appends an attempt with an auto-incremented `attempt_no` and current timestamp.
   * Call this once per execution attempt.
   */
  recordAttempt(attempt: Omit<Attempt, "attempt_no" | "timestamp">): void {
    this.attempts.push({
      ...attempt,
      attempt_no: this.attempts.length + 1,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Finalizes the session:
   * 1. If `finalSolution` is `'auto'`, generates it via the LLM reviewer.
   * 2. Validates the complete entry.
   * 3. Appends it to `{storagePath}/solved_book_{YYYY-MM-DD}.jsonl`.
   * 4. Optionally uploads to S3.
   * 5. Emits `solved-book:entry-written`.
   */
  async finalize(
    finalSolution: FinalSolution | "auto",
    rewardScore: number,
    opts?: {
      /** LLM client required when `finalSolution === 'auto'`. */
      llmClient?: Parameters<typeof GenerateFinalSolutionFn>[2];
      metadata?: Partial<SolvedBookMetadata>;
    },
  ): Promise<void> {
    let resolvedSolution: FinalSolution;
    if (finalSolution === "auto") {
      // Lazy-import to avoid pulling in the reviewer at module load time.
      const { generateFinalSolution } = await import("./reviewer.js");
      if (!opts?.llmClient) {
        throw new Error('An llmClient must be provided in opts when finalSolution is "auto"');
      }
      resolvedSolution = await generateFinalSolution(
        this.attempts,
        this.description,
        opts.llmClient,
      );
    } else {
      resolvedSolution = finalSolution;
    }

    const now = new Date();
    const metadata: SolvedBookMetadata = {
      timestamp: now.toISOString(),
      ...opts?.metadata,
    };
    if (opts?.metadata?.total_thinking_time_seconds === undefined) {
      metadata.total_thinking_time_seconds = Math.round(
        (now.getTime() - this.startedAt.getTime()) / 1000,
      );
    }

    const entry: SolvedBookEntry = {
      task_id: this.taskId,
      task_description: this.description,
      context: this.context,
      attempts: this.attempts,
      final_solution_optimized: resolvedSolution,
      reward_score: rewardScore,
      metadata,
    };

    // Validate before writing.
    validateSolvedBookEntry(entry);

    await this.emitter._writeEntry(entry);
  }
}

/**
 * Writes solved-book JSONL entries to local storage and optionally to S3.
 */
export class SolvedBookEmitter {
  private readonly storagePath: string;
  private readonly s3Config: S3Config | undefined;

  constructor(opts: SolvedBookEmitterOptions = {}) {
    const homeDir = resolveEffectiveHomeDir() ?? process.cwd();
    this.storagePath = opts.storagePath
      ? opts.storagePath.replace(/^~(?=$|[\\/])/, homeDir)
      : path.join(homeDir, ".openclaw", "solved-book");
    this.s3Config = opts.s3Config;
  }

  /**
   * Starts a new task recording session.
   * Call `session.recordAttempt()` for each attempt, then `session.finalize()`.
   */
  startTask(taskId: string, description: string, context?: TaskContext): TaskSession {
    return new TaskSession(taskId, description, context, this);
  }

  /** @internal Called by `TaskSession.finalize()`. */
  async _writeEntry(entry: SolvedBookEntry): Promise<void> {
    const line = `${JSON.stringify(entry)}\n`;

    // Write locally.
    const dateStr = toDateString(new Date(entry.metadata.timestamp));
    const filePath = path.join(this.storagePath, `solved_book_${dateStr}.jsonl`);
    await fs.mkdir(this.storagePath, { recursive: true });
    await fs.appendFile(filePath, line, "utf8");

    // Optionally write to S3.
    if (this.s3Config) {
      await this._uploadToS3(line, entry.metadata.timestamp).catch((err: unknown) => {
        // Non-fatal: warn but do not throw.
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(`[solved-book] S3 upload warning: ${message}\n`);
      });
    }

    solvedBookEvents.emit(SOLVED_BOOK_ENTRY_WRITTEN, entry);
  }

  private async _uploadToS3(jsonlLine: string, timestamp: string): Promise<void> {
    let S3Client: unknown;
    let PutObjectCommand: unknown;
    try {
      // Optional peer dependency — gracefully skip if not installed.
      const mod = await import("@aws-sdk/client-s3");
      S3Client = mod.S3Client;
      PutObjectCommand = mod.PutObjectCommand;
    } catch {
      process.stderr.write("[solved-book] @aws-sdk/client-s3 not installed; skipping S3 upload.\n");
      return;
    }

    const cfg = this.s3Config!;
    const dateStr = toDateString(new Date(timestamp));
    const key = [cfg.prefix?.replace(/\/$/, ""), `solved_book_${dateStr}.jsonl`]
      .filter(Boolean)
      .join("/");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clientCtor = S3Client as new (opts: any) => any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const commandCtor = PutObjectCommand as new (opts: any) => any;

    const client = new clientCtor({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint } : {}),
      ...(cfg.accessKeyId && cfg.secretAccessKey
        ? { credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey } }
        : {}),
    });

    await client.send(
      new commandCtor({
        Bucket: cfg.bucket,
        Key: key,
        Body: jsonlLine,
        ContentType: "application/x-ndjson",
      }),
    );
  }
}
