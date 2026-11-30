import type { FlagSeverity } from '@buffcore/contracts/inbox';
import { type Ctx, hookPoint } from '@buffcore/server';

/** A decided flag, as `onFlagDecided` tells of it. The note stays in the inbox: it is marked sensitive. */
export interface FlagDecision {
  itemId: string;
  type: string;
  severity: FlagSeverity;
  decision: 'resolved' | 'not_a_concern';
  ref: string;
  accountId: string | null;
  profileId: string | null;
}

type Decided = (ctx: Ctx, flag: FlagDecision) => Promise<void>;

/**
 * An operator decided a flag, with a note: the product's own protocol follows. Runs in the
 * decision's transaction (`ctx.em`): a failing answer leaves the flag open.
 */
export const onFlagDecided = hookPoint<Decided>('safety.onFlagDecided', 'all');
