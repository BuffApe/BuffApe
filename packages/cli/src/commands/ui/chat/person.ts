import { viewerSchema } from '@buffcore/contracts/workbench';
import type { HostApproval } from '../approval-authority.ts';
import type { UiIdentity } from '../host.ts';
import type { SaveConfiguration, SaveSource } from '../host-save.ts';
import {
  type MergeConfiguration,
  mergeContext,
  mergeTimeout,
  turnMergeConfiguration,
} from '../merge-authority.ts';

/** The server's person for this send only; never part of the chat or the agent's prompt. */
export interface TurnPerson extends MergeConfiguration, SaveConfiguration {
  identity: Pick<UiIdentity, 'viewer' | 'subject'>;
  hosted: boolean;
  approval?: HostApproval;
  mergeServer?: boolean;
  mergeSignal?: AbortSignal;
  signal?: AbortSignal;
}

/** Snapshot rights before awaiting startup, so another request cannot change this turn's person. */
export function personForTurn(
  source?: SaveSource & {
    identity?: UiIdentity;
    hosted?: boolean;
    approval?: HostApproval;
    merge?: MergeConfiguration['merge'];
    mergeTimeoutMs?: number;
    mergeServer?: boolean;
    mergeSignal?: AbortSignal;
    signal?: AbortSignal;
  },
): TurnPerson | undefined {
  if (!source?.identity || typeof source.hosted !== 'boolean') return undefined;
  const viewer = viewerSchema.safeParse(source.identity.viewer);
  if (viewer.success && Array.isArray(viewer.data.rights)) Object.freeze(viewer.data.rights);
  return viewer.success
    ? Object.freeze({
        identity: Object.freeze({
          viewer: Object.freeze(viewer.data),
          ...(typeof source.identity.subject === 'string'
            ? { subject: source.identity.subject }
            : {}),
        }),
        hosted: source.hosted,
        ...(source.save ? { save: source.save, saveTimeoutMs: source.saveTimeoutMs } : {}),
        ...(source.signal ? { signal: source.signal } : {}),
        ...(source.approval ? { approval: source.approval } : {}),
        ...(source.merge ? { merge: source.merge } : {}),
        ...(source.mergeTimeoutMs !== undefined ? { mergeTimeoutMs: source.mergeTimeoutMs } : {}),
        ...(source.mergeServer ? { mergeServer: true } : {}),
        ...(source.mergeSignal ? { mergeSignal: source.mergeSignal } : {}),
      })
    : undefined;
}

/** An engine with a merge hook needs its bound from the start. */
export function turnOptions<T extends MergeConfiguration>(options: T): T {
  if (options.merge) mergeTimeout(options.mergeTimeoutMs);
  return options;
}

/** This send's person: a server's own merge configuration wins, and a hook needs the verified viewer. */
export function turnPerson(
  options: MergeConfiguration,
  person: Parameters<typeof personForTurn>[0],
): TurnPerson | undefined {
  const configured = turnMergeConfiguration(options, person);
  const source = { ...person, ...configured };
  if (configured.merge) mergeContext(source);
  return personForTurn(source);
}
