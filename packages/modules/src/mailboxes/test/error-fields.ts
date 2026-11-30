/** JSON leaves standard Error fields out, including when an Error is nested in a log argument. */
export function errorFields(_key: string, value: unknown): unknown {
  return value instanceof Error
    ? { ...value, cause: value.cause, message: value.message, stack: value.stack }
    : value;
}
