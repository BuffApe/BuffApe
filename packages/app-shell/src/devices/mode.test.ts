import { QueryClient } from '@buffcore/sdk/react';
import { describe, expect, it, vi } from 'vitest';
import { createDeviceMode } from './mode.ts';

const SETTINGS = { pairing: { digits: 6 }, gate: { digits: 4 } };
const MILA = { id: 'p1', displayName: 'Mila', locale: 'es' };

function memoryStore(saved: unknown = null) {
  let value = saved;
  return {
    load: vi.fn(async () => value),
    save: vi.fn(async (next: object) => {
      value = next;
    }),
    clear: vi.fn(async () => {
      value = null;
    }),
    watch: vi.fn((_changed: (value: unknown) => void) => () => undefined),
    read: () => value,
  };
}

const grant = (secret: string, own = false) => ({
  secret,
  device: {
    id: 'd1',
    accountId: 'a1',
    name: 'Tablet',
    profileIds: ['p1'],
    createdBy: 'm1',
    createdAt: '2026-10-12T10:00:00.000Z',
    lastSeenAt: null,
  },
  own,
});

describe('createDeviceMode', () => {
  it('reads nothing it didn’t write: anything else in the store is member mode', async () => {
    for (const junk of ['text', 42, { kind: 'grant', secret: 7 }, { kind: 'other' }]) {
      const mode = createDeviceMode(memoryStore(junk), new QueryClient(), SETTINGS);
      expect(await mode.headers()).toBeNull();
      expect(mode.get()).toMatchObject({ loaded: true, record: null });
    }
  });

  it('an answer to an older grant changes nothing', async () => {
    const store = memoryStore();
    const mode = createDeviceMode(store, new QueryClient(), SETTINGS);
    await mode.enter(grant('new-secret'), false);
    mode.pick(MILA);
    mode.refused('device_unknown', { secret: 'old-secret' });
    mode.refused('profile_not_on_device', { secret: 'old-secret', profileId: 'p1' });
    expect(mode.get()).toMatchObject({ record: { secret: 'new-secret' }, profile: MILA });
    expect(await mode.headers()).toEqual({ secret: 'new-secret', profileId: 'p1' });
    // A refusal for another profile than the one picked now leaves it picked.
    mode.refused('consent_required', { secret: 'new-secret', profileId: 'p2' });
    expect(mode.get().profile).toEqual(MILA);
    mode.refused('consent_required', { secret: 'new-secret', profileId: 'p1' });
    expect(mode.get().profile).toBeNull();
  });

  it('a paused profile says so, keeps the grant, and goes back to the picker after', async () => {
    const mode = createDeviceMode(memoryStore(), new QueryClient(), SETTINGS);
    await mode.enter(grant('s'), false);
    mode.pick(MILA);
    // Another profile's refusal, or an older grant's, changes nothing.
    mode.refused('profile_paused', { secret: 's', profileId: 'p2' });
    mode.refused('profile_paused', { secret: 'old', profileId: 'p1' });
    expect(mode.get()).toMatchObject({ profile: MILA, paused: null });
    mode.refused('profile_paused', { secret: 's', profileId: 'p1' });
    expect(mode.get()).toMatchObject({ record: { secret: 's' }, profile: null, paused: MILA });
    expect(await mode.headers()).toEqual({ secret: 's' });
    mode.unpick();
    expect(mode.get()).toMatchObject({ profile: null, paused: null });
    // Picking again clears it too.
    mode.pick(MILA);
    mode.refused('profile_paused', { secret: 's', profileId: 'p1' });
    mode.pick(MILA);
    expect(mode.get()).toMatchObject({ profile: MILA, paused: null });
  });

  it('empties the query cache whenever someone else acts', async () => {
    const queries = new QueryClient();
    const mode = createDeviceMode(memoryStore(), queries, SETTINGS);
    const cached = () => queries.getQueryData(['GET', '/v1/notes']);
    queries.setQueryData(['GET', '/v1/notes'], { items: ["the member's"] });
    await mode.enter(grant('s'), true);
    expect(cached()).toBeUndefined();
    queries.setQueryData(['GET', '/v1/notes'], { items: ['the device’s'] });
    mode.pick(MILA);
    expect(cached()).toBeUndefined();
    queries.setQueryData(['GET', '/v1/notes'], { items: ['Mila’s'] });
    mode.unpick();
    expect(cached()).toBeUndefined();
  });

  it('refuses profile mode it couldn’t store, so a restart can’t fall back to the member', async () => {
    const store = memoryStore();
    store.save.mockRejectedValueOnce(new Error('full'));
    const mode = createDeviceMode(store, new QueryClient(), SETTINGS);
    await expect(mode.enter(grant('s', true), true)).rejects.toThrow('full');
    expect(mode.get().record).toBeNull();
  });

  it('a removed own device is marked, once the store still holds its grant, to end its session', async () => {
    const store = memoryStore();
    const mode = createDeviceMode(store, new QueryClient(), SETTINGS);
    await mode.enter(grant('s', true), true);
    mode.refused('device_unknown', { secret: 's' });
    // While the store is read, still profile mode: never the member, not even for a moment.
    expect(mode.get().record).toMatchObject({ kind: 'grant', secret: 's' });
    await vi.waitFor(() => expect(mode.get().record).toEqual({ kind: 'end-session' }), 5000);
    expect(await mode.headers()).toBeNull();
    await vi.waitFor(() => expect(store.read()).toEqual({ kind: 'end-session' }), 5000);
    await mode.sessionEnded();
    expect(mode.get()).toMatchObject({ record: null, start: 'sign-in' });
    expect(store.read()).toBeNull();
  });

  it('leaving through the gate is not a removal, though a call is refused while it runs', async () => {
    const store = memoryStore();
    const mode = createDeviceMode(store, new QueryClient(), SETTINGS);
    await mode.enter(grant('s', true), true);
    // A wrong PIN: the leave throws and the grant stays.
    await expect(
      mode.leave('welcome', () => Promise.reject(new Error('wrong_pin'))),
    ).rejects.toThrow();
    expect(mode.get().record).toMatchObject({ kind: 'grant', secret: 's' });
    // The server removes the device, then answers; a call in flight meets device_unknown first.
    await mode.leave('welcome', async () => {
      mode.refused('device_unknown', { secret: 's' });
    });
    expect(mode.get()).toMatchObject({ record: null, start: 'welcome' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.read()).toBeNull();
    expect(store.save).toHaveBeenCalledTimes(1);
  });

  it('another tab left through the gate first: a late refusal here follows it, never a removal', async () => {
    const store = memoryStore();
    const there = createDeviceMode(store, new QueryClient(), SETTINGS);
    await there.enter(grant('s', true), true);
    // This tab holds the same grant and hasn't heard of the other's change yet.
    const here = createDeviceMode(store, new QueryClient(), SETTINGS);
    expect(await here.headers()).toEqual({ secret: 's' });
    await there.leave('welcome', async () => undefined);
    here.refused('device_unknown', { secret: 's' });
    await vi.waitFor(() => expect(here.get().record).toBeNull(), 5000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.read()).toBeNull();
    expect(store.save).toHaveBeenCalledTimes(1);
  });

  it('a late refusal of an older grant leaves the new one in the store alone', async () => {
    // A paired device: one tab leaves for sign-in, a member signs in and turns it into profile
    // mode again; a tab still holding the paired grant meets device_unknown after.
    const store = memoryStore();
    const there = createDeviceMode(store, new QueryClient(), SETTINGS);
    await there.enter(grant('paired'), false);
    const here = createDeviceMode(store, new QueryClient(), SETTINGS);
    expect(await here.headers()).toEqual({ secret: 'paired' });
    await there.leave('sign-in', async () => undefined);
    await there.enter(grant('own', true), true);
    here.refused('device_unknown', { secret: 'paired' });
    await vi.waitFor(() => expect(here.get().record).toMatchObject({ secret: 'own' }), 5000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.read()).toMatchObject({ kind: 'grant', secret: 'own', own: true });
  });
});
