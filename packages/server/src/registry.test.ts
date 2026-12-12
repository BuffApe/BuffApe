// Registries, hook points and settings (F2.1, the kernel contract §3 and §4): a package owns them by
// its key; others contribute with no edit to the owner or the kernel; the start checks them once.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { App } from './app.ts';
import { resolveComposition } from './composition.ts';
import { defineModule, type ModuleManifest } from './module.ts';
import { hookPoint, registry } from './registry.ts';
import { settingsOf } from './settings.ts';

const m = (key: string, more: Partial<ModuleManifest> = {}): ModuleManifest =>
  defineModule({ key, description: `The ${key} package.`, ...more });
const appOf = (modules: ModuleManifest[], settings?: Record<string, unknown>) =>
  ({ composition: resolveComposition({ modules, ...(settings ? { settings } : {}) }) }) as App;

describe('a registry', () => {
  const colors = registry<{ hex: string }>('paint.colors', {
    check: (color) => (/^#[0-9a-f]{6}$/.test(color.hex) ? undefined : 'give it a hex like #aabbcc'),
  });

  it('merges what packages add, in composition order, for its owner to read', () => {
    const app = appOf([
      m('paint'),
      m('sky', { contributes: [colors.add({ blue: { hex: '#0000ff' } })] }),
      m('grass', { contributes: [colors.add({ green: { hex: '#00ff00' } })] }),
    ]);
    expect([...colors.entries(app)]).toEqual([
      ['blue', { hex: '#0000ff' }],
      ['green', { hex: '#00ff00' }],
    ]);
    expect(app.composition.contributions).toEqual([
      { from: 'sky', to: 'paint.colors', keys: ['blue'] },
      { from: 'grass', to: 'paint.colors', keys: ['green'] },
    ]);
  });

  it("stops the start on an entry its owner's check refuses, naming both packages", () => {
    const bad = m('sky', { contributes: [colors.add({ blue: { hex: 'blue' } })] });
    expect(() => appOf([m('paint'), bad])).toThrow(
      '"paint" refuses "blue" in "paint.colors" from "sky": give it a hex like #aabbcc.',
    );
  });

  it('stops the start on an entry naming one no package added, once every entry is merged', () => {
    const shades = registry<{ of: string }>('paint.shades', {
      checkComposed: (shade, _key, all) =>
        all.get('paint.colors')?.has(shade.of) ? undefined : `no package adds "${shade.of}"`,
    });
    // The shade comes before the color it names: the check waits for every package's entries.
    const light = m('light', { contributes: [shades.add({ pale: { of: 'blue' } })] });
    const sky = m('sky', { contributes: [colors.add({ blue: { hex: '#0000ff' } })] });
    expect(shades.entries(appOf([m('paint'), light, sky])).get('pale')).toEqual({ of: 'blue' });
    const dark = m('dark', { contributes: [shades.add({ deep: { of: 'red' } })] });
    expect(() => appOf([m('paint'), sky, dark])).toThrow(
      '"paint" refuses "deep" in "paint.shades" from "dark": no package adds "red".',
    );
  });

  it("skips a contribution to a package that isn't composed, and says so", () => {
    const app = appOf([m('sky', { contributes: [colors.add({ blue: { hex: 'no check' } })] })]);
    expect(colors.entries(app).size).toBe(0);
    expect(app.composition.skipped).toEqual([{ from: 'sky', to: 'paint.colors', keys: ['blue'] }]);
  });

  it('is named after its owner', () => {
    expect(() => registry('colors')).toThrow('"colors" isn\'t a registry name');
    expect(() => hookPoint('Paint.onMix', 'all')).toThrow("isn't a registry name");
  });
});

describe('a hook point', () => {
  type Mix = (a: string) => Promise<string | null>;
  const all = hookPoint<Mix>('paint.onMix', 'all');
  const first = hookPoint<Mix>('paint.name', 'first');
  const packages = [
    m('paint'),
    m('sky', { contributes: [all.add(async (a) => `sky ${a}`), first.add(async () => null)] }),
    m('grass', {
      contributes: [all.add(async (a) => `grass ${a}`), first.add(async (a) => `grass ${a}`)],
    }),
  ];

  it('is answered by every package in order (all), or by the first answer (first)', async () => {
    const app = appOf(packages);
    expect(await all.call(app, 'mix')).toEqual(['sky mix', 'grass mix']);
    expect(await first.call(app, 'mix')).toBe('grass mix');
    expect(await first.call(appOf([m('paint')]), 'mix')).toBeNull();
  });

  it('takes one answer per package', () => {
    const twice = m('sky', { contributes: [all.add(async () => 'a'), all.add(async () => 'b')] });
    expect(() => appOf([m('paint'), twice])).toThrow(
      '"sky" in "paint.onMix" is added twice by "sky"',
    );
  });

  it("reads a manifest's hooks as answers to the kernel's, and refuses a package's there", async () => {
    const audited: string[] = [];
    const audit = m('audit', {
      hooks: { 'server.audit': async (_ctx, entry) => void audited.push(entry.action) },
    });
    const app = appOf([audit, m('paint')]);
    expect([...(app.composition.registries.get('server.audit')?.keys() ?? [])]).toEqual(['audit']);
    // Each answer by package, for an owner that calls each on its own (privacy's retention).
    const dry = hookPoint<() => Promise<string>>('paint.onDry', 'all');
    const notes = m('notes', { contributes: [dry.add(async () => 'dry')] });
    expect([...dry.answers(appOf([m('paint'), notes])).keys()]).toEqual(['notes']);
    // A package's hook point is answered through its handle, never by name in `hooks`.
    const named = m('notes', { hooks: { 'paint.onDry': async () => 'dry' } as never });
    expect(() => appOf([m('paint'), named])).toThrow(
      `"notes" answers "paint.onDry" in hooks, which take only the kernel's (server.*): answer it in contributes, with the handle "paint" exports.`,
    );
  });
});

describe('settings', () => {
  const remind = m('remind', {
    settings: z.object({ perDay: z.number().int().min(1).default(3) }),
  });

  it('are read as the schema reads them, defaults filled in', () => {
    expect(settingsOf(appOf([remind]), 'remind')).toEqual({ perDay: 3 });
    expect(settingsOf(appOf([remind], { remind: { perDay: 5 } }), 'remind')).toEqual({ perDay: 5 });
    expect(() => settingsOf(appOf([m('quiet')]), 'quiet')).toThrow(
      'Module "quiet" declares no settings',
    );
    expect(() => settingsOf(appOf([]), 'remind')).toThrow('Module "remind" isn\'t composed');
  });

  it("stop the start when they don't fit, naming the package and the field", () => {
    expect(() => appOf([remind], { remind: { perDay: 0 } })).toThrow(
      'Module "remind"\'s settings don\'t fit its schema (perDay: ',
    );
    expect(() => appOf([m('quiet')], { quiet: {} })).toThrow(
      'Module "quiet" has no settings: remove settings.quiet from the composition.',
    );
    expect(appOf([remind], { gone: { x: 1 } }).composition.unusedSettings).toEqual(['gone']);
  });
});
