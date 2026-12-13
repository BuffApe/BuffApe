import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import {
  reportDiscardApi,
  reportDraftApi,
  reportSendApi,
  reportSendBody,
  reportStudioApi,
  reportStudioSendBody,
} from '@buffcore/contracts/workbench';
import { communityHome } from '../../community-home.ts';
import {
  buildDraft,
  discardDraft,
  MAX_PICTURE,
  type ReportOptions,
  ReportRefused,
  readMark,
  unlinkedReports,
} from '../../report/draft.ts';
import { discussionsUrl, removeDetails, sendSaved } from '../../report/send.ts';
import type { UiRoute } from './routes.ts';

/**
 * Problem reports' studio routes (C9). Owner only, local only: the page talks only to its own
 * server, which cleans, saves and sends.
 * - `GET /api/report` → `{ on, discussions }`: whether reports can go, and where an idea goes.
 * - `POST /api/report/draft` with the sheet's input, what only the page knows, the lines the person
 *   removed and the sheet's previous draft (deleted) → the cleaned, saved draft. Nothing leaves.
 * - `POST /api/report/send` `{ id, removed }` → the result.
 * - `POST /api/report/discard` `{ id }`: the sheet closed without Send; its draft goes.
 * A sheet's draft is marked with this run: only this run sends it, and the next start deletes it unsent.
 */

/** This studio run. */
const RUN = randomBytes(6).toString('hex');

/** At the studio's start: sheet drafts an earlier run left unsent (a closed tab) are deleted. */
export function sweepSheetDrafts(root: string, run = RUN): void {
  let names: string[] = [];
  try {
    names = readdirSync(unlinkedReports(root));
  } catch {}
  for (const name of names) {
    const id = name.match(/^([\w-]+)\.json\.sheet$/)?.[1];
    if (id && readMark(root, id, 'sheet') !== run) discardDraft(root, id);
  }
}

/** A 2 MB PNG in base64, plus the words, the studio's errors and the JSON around them. */
export const DRAFT_BODY_LIMIT = Math.ceil(MAX_PICTURE / 3) * 4 + 300_000;

export function reportRoutes(root: string, given: ReportOptions = {}): UiRoute[] {
  const options = { sheet: RUN, ...given };
  sweepSheetDrafts(root, options.sheet);
  const owner = { right: 'settings', own: true, origin: true } as const;
  const refused = (error: unknown) => {
    const message = (error as Error).message;
    if (message === 'too large') return { status: 413, body: { error: 'too large' } };
    if (error instanceof ReportRefused || (error as Error).name === 'ZodError')
      return { status: 400, body: { error: message || 'invalid' } };
    throw error;
  };
  const write = (handle: (body: () => Promise<unknown>) => Promise<unknown>) => ({
    ...owner,
    handle: async ({
      hosted,
      body,
    }: {
      hosted?: boolean;
      body: (limit?: number) => Promise<unknown>;
    }) => {
      if (hosted) return { status: 409, body: { error: 'hosted' } };
      try {
        return (await handle(() => body(DRAFT_BODY_LIMIT))) as { status: number; body: unknown };
      } catch (error) {
        return refused(error);
      }
    },
  });
  return [
    {
      method: 'GET',
      path: reportStudioApi,
      handle: async ({ hosted }) => ({
        status: 200,
        body: { on: !hosted && !!communityHome(options.env), discussions: discussionsUrl() },
      }),
    },
    {
      method: 'POST',
      path: reportDraftApi,
      ...write(async (body) => ({
        status: 201,
        body: await buildDraft((await body()) as never, root, options),
      })),
    },
    {
      method: 'POST',
      path: reportSendApi,
      ...write(async (body) => {
        const { id, removed } = reportStudioSendBody.parse(await body());
        if (removed.length) removeDetails(id, removed, root, options);
        return { status: 200, body: await sendSaved(id, root, options) };
      }),
    },
    {
      method: 'POST',
      path: reportDiscardApi,
      ...write(async (body) => {
        discardDraft(root, reportSendBody.parse(await body()).id);
        return { status: 200, body: {} };
      }),
    },
  ];
}
