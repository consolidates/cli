/**
 * Deterministic exit codes for scripts and AI agents:
 *   0 — Success
 *   1 — General or server error
 *   2 — Usage / argument validation error
 *   3 — Authentication / permission error (401, 403, missing key)
 *   4 — Resource not found (404)
 *   5 — Rate limited / network / timeout error (429, connection error)
 */
export const EXIT_CODE = {
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  AUTH: 3,
  NOT_FOUND: 4,
  NETWORK: 5,
} as const;

export type ExitCode = (typeof EXIT_CODE)[keyof typeof EXIT_CODE];

export interface CliErrorOptions {
  code: string;
  exitCode?: ExitCode;
  status?: number;
  hint?: string;
  details?: Record<string, unknown>;
}

export class CliError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;
  readonly status?: number;
  readonly hint?: string;
  readonly details?: Record<string, unknown>;

  constructor(message: string, options: CliErrorOptions) {
    super(message);
    this.name = "CliError";
    this.code = options.code;
    this.exitCode = options.exitCode ?? EXIT_CODE.ERROR;
    this.status = options.status;
    this.hint = options.hint;
    this.details = options.details;
  }

  toJSON(): Record<string, unknown> {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.status !== undefined ? { status: this.status } : {}),
        ...(this.hint ? { hint: this.hint } : {}),
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

export function usageError(message: string, hint?: string): CliError {
  return new CliError(message, {
    code: "invalid_usage",
    exitCode: EXIT_CODE.USAGE,
    hint,
  });
}

export function authError(message: string, hint?: string, status = 401): CliError {
  return new CliError(message, {
    code: "authentication_error",
    exitCode: EXIT_CODE.AUTH,
    status,
    hint:
      hint ??
      "Run `consolidate login` or set CONSOLIDATE_API_KEY=sk_... in your environment.",
  });
}

export function exitCodeForHttpStatus(status: number): ExitCode {
  if (status === 401 || status === 403) return EXIT_CODE.AUTH;
  if (status === 404) return EXIT_CODE.NOT_FOUND;
  if (status === 400 || status === 422) return EXIT_CODE.USAGE;
  if (status === 429 || status === 408 || status === 502 || status === 503 || status === 504) {
    return EXIT_CODE.NETWORK;
  }
  return EXIT_CODE.ERROR;
}
