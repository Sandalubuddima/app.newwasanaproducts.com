/** Codes the browser translates; see `errors` keys in the dictionaries. */
export type ErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "invalid"
  | "notFound"
  | "duplicate"
  | "ownAccount"
  | "outOfRange"
  | "dayClosed"
  | "notReady"
  | "unconfirmed"
  | "notSet"
  | "noChange"
  | "stale"
  | "needsConfirm"
  | "hasDifference"
  | "hasProduction"
  | "notLocked"
  | "oneOpening"
  | "server";

export const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  invalid: 400,
  notFound: 404,
  duplicate: 409,
  ownAccount: 409,
  outOfRange: 400,
  dayClosed: 409,
  notReady: 409,
  unconfirmed: 409,
  notSet: 409,
  noChange: 409,
  stale: 409,
  needsConfirm: 409,
  hasDifference: 409,
  hasProduction: 409,
  notLocked: 409,
  oneOpening: 409,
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
