import { raiseFlag } from '@buffcore/modules/safety';
import type { Ctx } from '@buffcore/server';
import { SAFETY_TEST_PHRASE } from './contract.ts';

/** The flag type a note with the test phrase raises; its panel in the console shows the note. */
export const PHRASE_FLAG = 'test_phrase';

/**
 * The playground's one safety rule, its configuration and not BuffCore's: a note holding the test
 * phrase raises a high flag, which pages every Owner. Call it in the note's transaction, so the
 * flag commits with the note. The flag names no one and holds no words: its ref is the note.
 */
export async function flagTestPhrase(
  ctx: Ctx,
  note: { id: string; body: string; accountId: string; profileId?: string | null },
): Promise<void> {
  if (!note.body.toLowerCase().includes(SAFETY_TEST_PHRASE)) return;
  await raiseFlag(ctx, {
    type: PHRASE_FLAG,
    severity: 'high',
    subject: 'A note matched the safety test phrase',
    ref: `note:${note.id}`,
    accountId: note.accountId,
    ...(note.profileId ? { profileId: note.profileId } : {}),
    detail: { noteId: note.id },
  });
}
