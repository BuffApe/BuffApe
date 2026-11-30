import type { Ctx } from './module.ts';
import { hookPoint } from './registry.ts';

/** Identity's check locks the account, then the membership, for the dispatch transaction. */
export const flowMemberCheck = hookPoint<
  (ctx: Ctx, accountId: string, memberId: string) => Promise<boolean>
>('identity.flowMember', 'first');
