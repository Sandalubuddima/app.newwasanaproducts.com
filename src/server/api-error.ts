/** Codes the browser translates; see `errors` keys in the dictionaries. */
export type ErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "invalid"
  | "notFound"
  | "duplicate"
  | "ownAccount"
  | "outOfRange"
  | "server";

export const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  invalid: 400,
  notFound: 404,
  duplicate: 409,
  ownAccount: 409,
  outOfRange: 400,
  server: 500,
};

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly fields: string[] = [],
  ) {
    super(code);
  }
}
