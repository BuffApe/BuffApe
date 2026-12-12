import { type RouteDef, route } from '@buffcore/contracts';
import { Body } from '@buffcore/contracts/content';
import { defineModule, handle } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { profilesModule } from './manifest.ts';
import { checkSettingsCarries } from './settings-check.ts';

const kind = 'learning_record';
const settings = z.object({ settings: z.record(z.string(), z.unknown()) });
const read = route({
  method: 'GET',
  path: '/v1/examples/settings',
  name: 'read_settings',
  description: 'Read synthetic profile settings to check their sensitive kind.',
  mcp: true,
  response: settings,
});
const module = (changes: Partial<RouteDef> = {}) =>
  defineModule({
    key: 'examples',
    description: 'A synthetic settings reader.',
    routes: [handle({ ...read, ...changes }, async () => ({ settings: {} }))],
  });
const start = (changes: Partial<RouteDef> = {}, named: string | null = kind) =>
  checkSettingsCarries([module(changes)], named ?? undefined);

it('starts when profile settings have no sensitive kind', () => {
  expect(() => start({}, null)).not.toThrow();
});

describe('MCP settings responses with a profile settings kind', () => {
  it.each([undefined, [], ['content']])(
    'refuses missing settings kind in carries %j',
    (carries) => {
      expect(() => start({ carries })).toThrow(
        'Route "examples.read_settings" returns settings: add "learning_record" to its carries.',
      );
    },
  );

  it.each([
    settings,
    z.object({ profiles: z.array(settings.optional().nullable()) }),
    z.union([z.object({ ok: z.literal(true) }), settings]),
    z.intersection(z.object({ id: z.string() }), settings),
    z.record(z.string(), settings),
    z.lazy(() => settings),
  ])('refuses a settings key inside response schemas (%#)', (response) => {
    expect(() => start({ response })).toThrow('add "learning_record" to its carries');
  });

  it('starts when carries includes the configured kind alongside other kinds', () => {
    expect(() => start({ carries: ['contact', kind] })).not.toThrow();
  });

  it('leaves content blocks alone, and refuses a block-shaped reader of profile settings', () => {
    const page = z.object({ title: z.string(), content: z.object({ body: Body }) });
    expect(() => start({ response: page })).not.toThrow();
    expect(() => start({ response: z.object({ page, profile: settings }) })).toThrow(
      'add "learning_record" to its carries',
    );
    // A product's route shaped like a block, without the marker, still carries profile settings.
    const probe = z.object({
      id: z.string(),
      type: z.enum(['child', 'adult']),
      version: z.number(),
      settings: z.record(z.string(), z.unknown()),
    });
    expect(() => start({ response: probe })).toThrow('add "learning_record" to its carries');
  });

  it('leaves closed routes and responses without a settings key alone', () => {
    expect(() =>
      start({ mcp: undefined, closedBecause: 'A person reads this in the console.' }),
    ).not.toThrow();
    expect(() => start({ response: z.object({ setting: z.string() }) })).not.toThrow();
    expect(() => start({ response: z.literal('settings') })).not.toThrow();
  });
});

it('runs at start from profiles, over every composed package', async () => {
  const profiles = profilesModule({
    displayPrefix: 'P',
    settings: z.object({}),
    settingsKind: kind,
  });
  const app = { modules: [profiles, module()] } as never;
  await expect(profiles.plugin?.({} as never, app)).rejects.toThrow('add "learning_record"');
  const fine = { modules: [profiles, module({ carries: [kind] })] } as never;
  await expect(profiles.plugin?.({} as never, fine)).resolves.toBeUndefined();
});
