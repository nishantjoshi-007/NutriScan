/**
 * Typed failure for every AI call. Services throw this; screens map `kind` to a message
 * with `aiErrorMessageKey()` and decide how to present it. Services never show UI.
 */
export type AiErrorKind =
  | "config" // missing / rejected API key, model not found
  | "network" // no connection, DNS, TLS
  | "timeout" // request aborted after the client timeout
  | "rate_limit" // HTTP 429 after retries
  | "server" // HTTP 5xx after retries
  | "blocked" // prompt or candidate blocked by safety / recitation, or no candidates
  | "truncated" // finishReason MAX_TOKENS: JSON cannot be trusted
  | "invalid_response" // not JSON, or JSON that fails the zod schema
  | "http"; // any other non-2xx

export class AiError extends Error {
  readonly kind: AiErrorKind;
  readonly status?: number;
  /** Short machine detail for logs (never user-facing, never contains payloads). */
  readonly detail?: string;

  constructor(kind: AiErrorKind, message: string, options: { status?: number; detail?: string; cause?: unknown } = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AiError";
    this.kind = kind;
    this.status = options.status;
    this.detail = options.detail;
  }

  /** True for kinds where asking the user to try again is reasonable. */
  get retryable(): boolean {
    return this.kind === "network" || this.kind === "timeout" || this.kind === "rate_limit" || this.kind === "server";
  }
}

export function isAiError(error: unknown): error is AiError {
  return (
    error instanceof AiError || (typeof error === "object" && error !== null && (error as AiError).name === "AiError")
  );
}

/** i18n key for the user-facing explanation of an AI failure. Falls back to the generic key. */
export function aiErrorMessageKey(error: unknown): string {
  if (!isAiError(error)) return "ai.errors.unknown";
  return `ai.errors.${error.kind}`;
}
