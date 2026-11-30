// Where the work runs. On a person's own computer a product names no machine: it is "This computer".
// A host that runs it elsewhere names it, and its words come as the product's `machine`.
import { useT } from '@buffcore/i18n/react';
import type { StudioProduct } from '../types.ts';

/** The machine as a heading ("This computer") and inside a sentence ("on this computer"). */
export function useMachine(product: Pick<StudioProduct, 'machine'>) {
  const t = useT();
  return {
    name: product.machine ?? t('studio.frame.rail.computer'),
    short: product.machine ?? t('studio.frame.rail.computerShort'),
  };
}
