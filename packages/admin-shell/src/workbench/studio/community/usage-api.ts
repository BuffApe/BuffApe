// Usage sharing's calls to the studio's own server (C8): the reply, the person's acts, the page's
// copy of the install ID, the export, and the studio's own events. The browser never sends to the
// project's home: its server records, and sends only with the person's yes.
import {
  type UsageBody,
  type UsageEventBody,
  type UsageReply,
  usageApi,
  usageEventApi,
  usageInstall,
  usageInstallApi,
  usageInstallReply,
  usageLogApi,
  usageReply,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { useEffect, useRef } from 'react';
import type { HeartLinkValue } from './heart-api.ts';

/** Where the page keeps its copy of the install ID (a new port starts empty; the server repairs it). */
export const INSTALL_KEY = 'ape.usage.install';

const call = ({ token, fetch }: HeartLinkValue, path: string, body?: unknown) =>
  fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', [workbenchApi.tokenHeader]: token },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

/**
 * The reply, after an act or a read. A forget the home didn't take answers `failed`, so the page
 * says honestly that nothing was deleted; any other failure answers undefined.
 */
export async function usageCall(
  link: HeartLinkValue,
  body?: UsageBody,
): Promise<UsageReply | 'failed' | undefined> {
  try {
    const res = await call(link, usageApi, body);
    if (res.status === 502) return 'failed';
    if (!res.ok) return undefined;
    const reply = usageReply.parse(await res.json());
    if (reply.install) keepInstall(reply.install);
    return reply;
  } catch {
    return undefined;
  }
}

function keepInstall(install: unknown) {
  try {
    localStorage.setItem(INSTALL_KEY, JSON.stringify(install));
  } catch {}
}

/** Hands the page's copy to its server, which settles the two copies; the page keeps the answer. */
export async function settleInstall(link: HeartLinkValue): Promise<void> {
  let held: unknown = null;
  try {
    held = JSON.parse(localStorage.getItem(INSTALL_KEY) ?? 'null');
  } catch {}
  const copy = usageInstall.safeParse(held);
  try {
    const res = await call(link, usageInstallApi, copy.success ? copy.data : null);
    if (res.ok) keepInstall(usageInstallReply.parse(await res.json()).install);
  } catch {}
}

/** The whole log, as `ape usage log --json` prints it, saved as a file the person keeps. */
export async function exportLog(link: HeartLinkValue): Promise<void> {
  try {
    const res = await call(link, usageLogApi);
    if (!res.ok) return;
    const file = new Blob([`${JSON.stringify(await res.json(), null, 2)}\n`], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: 'usage-log.json' });
    a.click();
    // The browser starts the download after this tick: revoke on the next one.
    setTimeout(() => URL.revokeObjectURL(url));
  } catch {}
}

let sender: ((event: UsageEventBody) => void) | undefined;

/** The provider sets the sender while sharing is on; without it every event is dropped here. */
export function setUsageSender(link: HeartLinkValue | undefined) {
  sender = link && ((event) => void call(link, usageEventApi, event).catch(() => undefined));
}

/** One of the studio's own events; the server checks it against the list. */
export function studioEvent(name: UsageEventBody['name'], props: UsageEventBody['props']) {
  sender?.({ name, props });
}

/** `error_shown { area, code }` each time `area` turns from absent to given; never a message. */
export function useErrorShown(area: string | false | undefined, code: string) {
  const shown = useRef(false);
  useEffect(() => {
    if (!area) shown.current = false;
    else if (!shown.current) {
      shown.current = true;
      studioEvent('error_shown', { area, code });
    }
  }, [area, code]);
}

/** `update_notice { action, from, to }` for the version sheet's acts (C3's sheet, one line each). */
export function updateNotice(
  action: 'opened' | 'skipped' | 'upgrade_started',
  news: { current: string; latest: string } | null | undefined,
) {
  if (news) studioEvent('update_notice', { action, from: news.current, to: news.latest });
}
