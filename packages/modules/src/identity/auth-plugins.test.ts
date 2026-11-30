import { createTestApp } from '@buffcore/server/testing';
import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth';
import { genericOAuth } from 'better-auth/plugins';
import { expect, it, vi } from 'vitest';
import { authPlugins, closeAuth } from './index.ts';
import identity from './manifest.ts';

vi.setConfig({ testTimeout: 120_000 });

async function register(key: string, plugin: BetterAuthPlugin): Promise<void> {
  const t = await createTestApp({
    modules: [
      identity,
      {
        key: 'test_auth',
        description: 'Contribute a sign-in plugin.',
        contributes: [authPlugins.add({ [key]: () => [plugin] })],
      },
    ],
  });
  await closeAuth(t.app);
  await t.close();
}

it.each<BetterAuthPlugin>([
  {
    id: 'extra',
    schema: { user: { fields: { sign_in_method: { type: 'string', input: true } } } },
  },
  { id: 'extra', schema: { user: { fields: { signInMethod: { type: 'string', input: true } } } } },
  {
    id: 'extra',
    schema: {
      people: {
        modelName: 'users',
        fields: { source: { type: 'string', fieldName: 'sign_in_method', defaultValue: 'seed' } },
      },
    },
  },
])('refuses to register a plugin that declares the seed provenance column', async (plugin) => {
  await expect(register('extra', plugin)).rejects.toThrow('reserved user field "sign_in_method"');
});

it.each<{ name: string; user: BetterAuthOptions['user']; error: string }>([
  {
    name: 'an additional field mapped to the provenance column',
    user: { additionalFields: { source: { type: 'string', fieldName: 'sign_in_method' } } },
    error: 'reserved user field "sign_in_method"',
  },
  {
    name: 'an additional field with the provenance name',
    user: { additionalFields: { signInMethod: { type: 'string' } } },
    error: 'reserved user field "sign_in_method"',
  },
  {
    name: 'a core field mapped to the provenance column',
    user: { fields: { image: 'sign_in_method' } },
    error: 'reserved user field "sign_in_method"',
  },
  {
    name: 'an additional field with the seed default',
    user: { additionalFields: { source: { type: 'string', defaultValue: 'seed' } } },
    error: 'Auth user field default "seed" is reserved',
  },
])('refuses $name added during plugin initialization', async ({ user, error }) => {
  const plugin: BetterAuthPlugin = { id: 'extra', init: () => ({ options: { user } }) };
  await expect(register('extra', plugin)).rejects.toThrow(error);
});

it('refuses a provenance column alias added to the initialized user table', async () => {
  const plugin: BetterAuthPlugin = {
    id: 'extra',
    init({ tables }) {
      const user = tables.user;
      if (!user) throw new Error('Expected a user table');
      user.fields.source = { type: 'string', fieldName: 'sign_in_method' };
    },
  };
  await expect(register('extra', plugin)).rejects.toThrow('reserved user field "sign_in_method"');
});

it('registers an unreserved user field and column added during plugin initialization', async () => {
  const plugin: BetterAuthPlugin = {
    id: 'extra',
    init: () => ({
      options: {
        user: {
          additionalFields: {
            source: { type: 'string', fieldName: 'external_source', defaultValue: 'external' },
          },
        },
      },
    }),
  };
  await expect(register('extra', plugin)).resolves.toBeUndefined();
});

it('refuses to register a plugin with the reserved seed ID', async () => {
  await expect(register('extra', { id: 'seed' })).rejects.toThrow('ID "seed" is reserved');
});

it('refuses a plugin contribution under the reserved seed key', async () => {
  await expect(register('seed', { id: 'extra' })).rejects.toThrow('"seed" is reserved');
});

it('refuses a Generic OAuth provider with the reserved seed ID before initialization', async () => {
  const plugin = genericOAuth({ config: [{ providerId: 'seed', clientId: 'test-client' }] });
  const init = vi.spyOn(plugin, 'init');
  await expect(register('extra', plugin)).rejects.toThrow('Auth provider ID "seed" is reserved');
  expect(init).not.toHaveBeenCalled();
});

it('registers a Generic OAuth provider with an available ID', async () => {
  const plugin = genericOAuth({ config: [{ providerId: 'example', clientId: 'test-client' }] });
  await expect(register('extra', plugin)).resolves.toBeUndefined();
});

it('refuses the reserved seed provider ID in a plugin option', async () => {
  await expect(register('extra', { id: 'extra', options: { providerId: 'seed' } })).rejects.toThrow(
    'Auth provider ID "seed" is reserved',
  );
});

it('refuses the reserved seed provider ID added during plugin initialization', async () => {
  const plugin: BetterAuthPlugin = {
    id: 'extra',
    init: () => ({ context: { socialProviders: [{ id: 'seed' }] } }),
  };
  await expect(register('extra', plugin)).rejects.toThrow('Auth provider ID "seed" is reserved');
});
