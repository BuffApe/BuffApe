import { type Ctx, hookPoint, type Subject } from '@buffcore/server';

export interface PartMove extends Subject {
  fromAccountId: string;
  toAccountId: string;
}

/** After the part's moveTo, each package moves its own rows using ctx.em in this transaction.
 * Throwing rolls everything back. Do not perform external effects here; enqueue them instead.
 */
export const onMovePart = hookPoint<(ctx: Ctx, move: PartMove) => Promise<void>>(
  'identity.onMovePart',
  'all',
);

/** After rows and rights move, still in the transaction. Contains no email or token. */
export const onPartMoved = hookPoint<(ctx: Ctx, move: PartMove) => Promise<void>>(
  'identity.onPartMoved',
  'all',
);

/** The product's accept page. Identity adds the token as a fragment after this hook returns. */
export const partOfferLink = hookPoint<(ctx: Ctx) => Promise<string | null>>(
  'identity.partOfferLink',
  'first',
);
