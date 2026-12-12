// Test-only: calls to the records' routes as someone, and the draft as a caller saw it.
import { actAs, type TestApp } from '@buffcore/modules/testing';
import type { Actor } from '@buffcore/server';
import { owner } from './app.ts';

export const BASE = '/v1/admin/ext/publish/records';

export function callsOn(t: () => TestApp) {
  const call = (actor: Actor, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    t().server.inject({
      method,
      url: url.startsWith('/v1/') ? url : `${BASE}${url}`,
      headers: actAs(actor),
      ...(payload ? { payload } : {}),
    });
  /** The record as the Owner reads it now. */
  const read = async (itemId: string) => (await call(owner, 'GET', `/${itemId}`)).json();
  /** The draft's version and revision as a caller sees it now. */
  const seen = async (itemId: string) => {
    const { draftVersionId: versionId, revision } = await read(itemId);
    return { versionId, revision } as { versionId: string; revision: string };
  };
  /** An update's base: the draft its editor opened. */
  const base = async (itemId: string) => {
    const { versionId, revision } = await seen(itemId);
    return { baseVersionId: versionId, revision };
  };
  return { call, read, seen, base };
}
