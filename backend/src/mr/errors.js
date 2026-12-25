/** A daily limit was reached. The run stops normally and the next run resumes from the checkpoint. */
export class LimitReached extends Error {
  constructor(kind, detail = "") {
    super(`daily limit reached: ${kind}${detail ? ` (${detail})` : ""}`);
    this.kind = kind;
  }
}

/** stop_reason max_tokens: the output was cut off and is thrown away. */
export class TruncatedError extends Error {}

/** stop_reason refusal. */
export class RefusalError extends Error {}

/** The JSON step returned text that does not parse or does not match the schema. */
export class InvalidJsonError extends Error {}

/** One item failed (bad JSON, truncation, refusal): the run moves on to the next item. */
export function isItemLevelError(err) {
  return err instanceof TruncatedError || err instanceof RefusalError || err instanceof InvalidJsonError;
}
