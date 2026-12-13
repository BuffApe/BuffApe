// Problem reports' calls to the studio's own server (C9), the way any part of the studio opens the
// sheet, and the studio's last errors. The page never sends to the project's home: its server
// cleans, saves and sends, and only on the person's Send.
import {
  type ReportDraft,
  type ReportResult,
  type ReportStudioDraftBody,
  type ReportStudioError,
  type ReportStudioReply,
  reportDiscardApi,
  reportDraft,
  reportDraftApi,
  reportResult,
  reportSendApi,
  reportStudioApi,
  reportStudioReply,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import type { HeartLinkValue } from './heart-api.ts';

const call = async ({ token, fetch }: HeartLinkValue, path: string, body?: unknown) => {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', [workbenchApi.tokenHeader]: token },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!res.ok) {
    const answer = (await res.json().catch(() => ({}))) as { error?: unknown };
    throw new Error(typeof answer.error === 'string' ? answer.error : String(res.status));
  }
  return res.json();
};

/** Whether reports can go here, and where an idea goes; undefined when the server was away. */
export const reportState = (link: HeartLinkValue): Promise<ReportStudioReply | undefined> =>
  call(link, reportStudioApi)
    .then((body) => reportStudioReply.parse(body))
    .catch(() => undefined);

/** The cleaned draft, saved by the server; nothing has left the computer. */
export const draftReport = async (
  link: HeartLinkValue,
  body: ReportStudioDraftBody,
): Promise<ReportDraft> => reportDraft.parse(await call(link, reportDraftApi, body));

/** Sends the draft the person saw, without the lines they removed. */
export const sendReport = async (
  link: HeartLinkValue,
  id: string,
  removed: string[],
): Promise<ReportResult> => reportResult.parse(await call(link, reportSendApi, { id, removed }));

/** The sheet closed without Send: its draft file goes. */
export const discardReport = (link: HeartLinkValue, id: string): Promise<void> =>
  call(link, reportDiscardApi, { id }).then(
    () => undefined,
    () => undefined,
  );

export type ReportFrom = { area: string; code: string };

let opener: ((from?: ReportFrom) => void) | undefined;
const heard = new Set<() => void>();
const tell = () => {
  for (const listener of heard) listener();
};

/** The flag listens while reports can go; a "Report this" link calls it with its error. */
export function onReportOpen(open: (from?: ReportFrom) => void): () => void {
  opener = open;
  tell();
  return () => {
    if (opener === open) opener = undefined;
    tell();
  };
}
export const openReport = (from?: ReportFrom) => opener?.(from);

/** Whether a "Report this" link has somewhere to go (for `useSyncExternalStore`). */
export const reportable = {
  subscribe(listener: () => void) {
    heard.add(listener);
    return () => heard.delete(listener);
  },
  now: () => !!opener,
};

const errors: ReportStudioError[] = [];

/** One of the studio's errors, kept for the next report (the last 20; cleaned by the server). */
export function noteError(error: ReportStudioError) {
  // Cut to the contract's limits, so one long error never makes every draft fail.
  errors.push({
    code: error.code.slice(0, 80),
    message: error.message.slice(0, 2000),
    ...(error.stack && { stack: error.stack.slice(0, 8000) }),
  });
  if (errors.length > 20) errors.shift();
}
export const studioErrors = () => [...errors];
