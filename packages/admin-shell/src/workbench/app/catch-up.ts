import type { NewChat } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { z } from 'zod';
import type { StudioActions } from './actions.ts';

const conflict = z.object({
  ok: z.literal(false),
  reason: z.literal('conflict'),
});

/** Only a reported conflict opens fixes; ordinary refusals stay on the current page. */
export async function catchUpChange(
  actions: StudioActions,
  change: string,
  t: T,
  onStep?: (body: NewChat, text: string) => void,
): Promise<void> {
  const result = conflict.safeParse(await actions.catchUp?.(change));
  if (result.success)
    onStep?.({ page: 'work', work: 'fixes', change }, t('studio.loop.lane.fixConflicts'));
}
