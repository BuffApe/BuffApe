import { createHash } from 'node:crypto';
import type { ReportDraft } from '@buffcore/contracts/workbench';
import { EMAIL } from './clean.ts';
import { stripPng } from './png.ts';

/**
 * The one body a report sends (C9), built the same way when it is drafted (its hash is saved with
 * the draft, and it is what the sheet and the terminal show) and when it is sent: every string
 * cleaned again, the picture rebuilt again, exactly these bytes POSTed. A line the person removed
 * is never in it; the install ID and usage events are, only when the draft was made with sharing on.
 * `details` goes as an object, each kept line's key to its cleaned text: the home's contract.
 */
export function bodyBytes(draft: ReportDraft, clean: (text: string) => string): string {
  const picture =
    draft.picture && stripPng(Buffer.from(draft.picture, 'base64'))?.toString('base64');
  // The reply address stays as typed only while it is one address and nothing else.
  const email = draft.email && (clean(draft.email) === EMAIL ? draft.email : clean(draft.email));
  return JSON.stringify({
    kind: draft.kind,
    what: clean(draft.what),
    ...(draft.expected !== undefined && { expected: clean(draft.expected) }),
    details: Object.fromEntries(
      draft.details.filter((d) => !d.removed).map(({ key, value }) => [key, clean(value)]),
    ),
    ...(draft.picture && { picture: picture ?? '' }),
    ...(email && { email }),
    ...(draft.install && { install: draft.install }),
  });
}

export const bodyHash = (bytes: string) => createHash('sha256').update(bytes).digest('hex');
