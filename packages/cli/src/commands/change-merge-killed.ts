import { t } from './change-merge.en.ts';

/** The signals a check can be stopped by that are worth naming; any other reads as a plain stop. */
const NAMED = ['SIGKILL', 'SIGTERM', 'SIGINT', 'SIGHUP', 'SIGSEGV', 'SIGABRT'] as const;
export type StopSignal = (typeof NAMED)[number] | 'other';

/** A signal name from a check's JSON or a child's end, cut down to the closed list; none when absent. */
export const stopSignal = (value: unknown): StopSignal | undefined =>
  typeof value !== 'string' || !value
    ? undefined
    : (NAMED.find((name) => name === value) ?? 'other');

/**
 * The fixed sentence for a check (or, without a name, the whole `ape change --check` run) that a
 * signal stopped: only the label, a name from the closed list and whole minutes are filled in.
 */
export function killedText(name: string | undefined, signal: StopSignal, seconds = 0): string {
  const values = {
    signal: signal === 'other' ? '' : ` (${signal})`,
    minutes: Math.floor(seconds / 60),
  };
  return name === undefined
    ? t('change.merge.why.killedAll', values)
    : t('change.merge.why.killed', { ...values, name });
}
