// What a gate step answers: what it measured, and the checks that failed (none: it passed).
export type Result = { measured: Record<string, unknown>; failed: string[]; skipped?: string };

export const result = (): Result => ({ measured: {}, failed: [] });

export const check = (r: Result, ok: boolean, what: string) => {
  if (!ok) r.failed.push(what);
};
