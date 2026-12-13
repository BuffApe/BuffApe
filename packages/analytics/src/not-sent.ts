// What the list declares but nothing sends yet: the studio's pieces for these are still to come.
// The public list names them in its "Not sent yet" note instead of its table, and the sample never
// shows them. The check still accepts every declared event; this changes only what the docs claim.
import type { EVENTS, EventName } from './events.ts';

type Props<N extends EventName> = (typeof EVENTS)[N]['props'];
type ChoiceValues<P> = P extends { kind: 'choice'; values: readonly (infer V)[] } ? V : never;

/** A whole event not sent yet, or the values of one of its choices not sent yet. */
export type NotSent = {
  [N in EventName]:
    | { readonly event: N }
    | {
        [K in keyof Props<N> & string]: {
          readonly event: N;
          readonly prop: K;
          readonly values: readonly ChoiceValues<Props<N>[K]>[];
        };
      }[keyof Props<N> & string];
}[EventName];

export const NOT_SENT_YET: readonly NotSent[] = [
  { event: 'loop_step_done' },
  {
    event: 'error_shown',
    prop: 'area',
    values: [
      'create',
      'studio',
      'checks',
      'merge',
      'install',
      'extensions',
      'content',
      'deploy',
      'upgrade',
      'community',
      'mcp',
    ],
  },
  {
    event: 'error_shown',
    prop: 'code',
    values: [
      'offline',
      'unavailable',
      'invalid',
      'missing',
      'refused',
      'conflict',
      'install_failed',
      'auth_required',
      'agent_not_acp',
      'crashed',
    ],
  },
  { event: 'check_finished', prop: 'kind', values: ['types', 'lint', 'tests'] },
  { event: 'agent_connected', prop: 'agent', values: ['claude-code', 'codex', 'opencode'] },
  { event: 'preview_started', prop: 'target', values: ['ios', 'android'] },
];

/** Whether the whole event is not sent yet. */
export const unsentEvent = (name: string): boolean =>
  NOT_SENT_YET.some((entry) => entry.event === name && !('prop' in entry));

/** Whether this value of the event's property is not sent yet. */
export const unsentValue = (name: string, prop: string, value: unknown): boolean =>
  NOT_SENT_YET.some(
    (entry) =>
      entry.event === name &&
      'prop' in entry &&
      entry.prop === prop &&
      (entry.values as readonly unknown[]).includes(value),
  );
