import { EventEmitter } from 'node:events';
import type { Scene } from '@buffcore/config';
import type { Page } from 'playwright-core';
import { expect, it } from 'vitest';
import {
  sceneRequests,
  settleRequests,
  unsettledLoads,
} from './commands/prototype/snapshot-requests.ts';

const urls = { app: 'http://localhost:4302', admin: 'http://localhost:4301' };
const scene = { key: 'one', surface: 'app' } as Scene;

function observed(requests = { apiCalls: false, untrackedRequests: false }) {
  const context = new EventEmitter();
  const events = Object.assign(new EventEmitter(), { context: () => context });
  const page = events as unknown as Page;
  const covered = new Set(['/_scene', '/api/color']);
  const load = sceneRequests(
    page,
    { urls, coversRequest: (_scene, url) => covered.has(url.pathname), requests },
    scene,
  );
  const get = (path: string, resource: string) => {
    const sent = {
      url: () => urls.app + path,
      method: () => 'GET',
      resourceType: () => resource,
      isNavigationRequest: () => resource === 'document',
    };
    context.emit('request', sent);
    events.emit('request', sent);
    context.emit('response', { request: () => sent, status: () => 200 });
  };
  return { get, found: load.facts, load };
}

it('keeps request facts across looks and every load of the same scene', async () => {
  const first = observed();
  first.get('/_scene', 'document');
  await first.load.finish();
  expect(first.found).toEqual({ apiCalls: false, untrackedRequests: false });
  first.get('/api/color', 'fetch');
  first.load.look();
  first.get('/_scene', 'document');
  await first.load.finish();
  expect(first.found).toEqual({ apiCalls: true, untrackedRequests: false });
  // A check load of the same scene adds to the same facts: its uncovered request counts.
  const check = observed(first.found);
  check.get('/another.svg', 'image');
  await settleRequests(first.found);
  expect(first.found).toEqual({ apiCalls: true, untrackedRequests: true });
  const fresh = observed();
  await settleRequests(fresh.found);
  expect(fresh.found).toEqual({ apiCalls: false, untrackedRequests: false });
});

it('does not track a look that navigates the page twice', async () => {
  const twice = observed();
  twice.get('/_scene', 'document');
  twice.get('/_scene', 'document');
  await twice.load.finish();
  expect(twice.found.untrackedRequests).toBe(true);
});

it('forgets settled loads, so a long run does not keep every page request', async () => {
  const first = observed();
  first.get('/_scene', 'document');
  const check = observed(first.found);
  check.get('/_scene', 'document');
  expect(unsettledLoads(first.found)).toBe(2);
  await settleRequests(first.found);
  expect(unsettledLoads(first.found)).toBe(0);
  // A retry's load after a settle still counts, and is forgotten once settled in turn.
  const retry = observed(first.found);
  retry.get('/another.svg', 'image');
  expect(unsettledLoads(first.found)).toBe(1);
  await settleRequests(first.found);
  expect(first.found.untrackedRequests).toBe(true);
  expect(unsettledLoads(first.found)).toBe(0);
});
