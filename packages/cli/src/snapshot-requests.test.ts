import { EventEmitter } from 'node:events';
import type { Scene } from '@buffcore/config';
import type { Page } from 'playwright-core';
import { expect, it } from 'vitest';
import { sceneRequests } from './commands/prototype/snapshot-requests.ts';

const urls = { app: 'http://localhost:4302', admin: 'http://localhost:4301' };
const scene = { key: 'one', surface: 'app' } as Scene;

function observed(requests = { apiCalls: false, untrackedRequests: false }) {
  const context = new EventEmitter();
  const events = Object.assign(new EventEmitter(), { context: () => context });
  const page = events as unknown as Page;
  const found = sceneRequests(page, { urls, hasAsset: () => false, requests }, scene);
  const get = (path: string, resource: string) =>
    context.emit('request', {
      url: () => urls.app + path,
      method: () => 'GET',
      resourceType: () => resource,
      isNavigationRequest: () => resource === 'document',
    });
  return { get, found };
}

it('keeps request facts across looks and a replay of the same scene', () => {
  const first = observed();
  first.get('/_scene', 'document');
  expect(first.found).toEqual({ apiCalls: false, untrackedRequests: false });
  first.get('/api/color', 'fetch');
  first.get('/_scene', 'document');
  expect(first.found).toEqual({ apiCalls: true, untrackedRequests: false });
  const replay = observed(first.found);
  replay.get('/another.svg', 'image');
  expect(replay.found).toEqual({ apiCalls: true, untrackedRequests: true });
  expect(observed().found).toEqual({ apiCalls: false, untrackedRequests: false });
});
