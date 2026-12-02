import type { HostPartSources } from '@buffcore/contracts/workbench';
import type { Theme } from '@buffcore/tokens';
import { describe, expect, it } from 'vitest';
import { harborTheme } from '../../../apps/playground/prototype/studio-host-theme.ts';
import { FONT_SHEET } from './commands/ui/fonts.ts';
import { pageHtml } from './commands/ui/page.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, type UiServerOptions } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

function options(): UiServerOptions {
  return {
    product: 'Synthetic host',
    script: async () => '',
    stack: new Stack('.', { app: '', admin: '', api: '' }),
    runner: new Runner('.'),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
}
const signIn = async () => null;
const harbor = harborTheme;

describe('a host that passes nothing new', () => {
  it('serves exactly the page it served before: no host data, no theme data', () => {
    expect(pageHtml('Example')).toBe(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Example studio</title><link rel="stylesheet" href="${FONT_SHEET}" referrerpolicy="no-referrer"></head><body><div id="root"></div><script type="module" src="/page.js"></script></body></html>`,
    );
    expect(() => createUiServer(options()).close()).not.toThrow();
  });
});

describe('a host theme', () => {
  it('starts with a theme made from studioTheme and hands the page its tokens as JSON data', () => {
    expect(() => createUiServer({ ...options(), theme: harbor }).close()).not.toThrow();
    const html = pageHtml('Example', undefined, false, { ...harbor, label: '</script>' });
    const data = html.match(/<script id="studio-theme" type="application\/json">(.*?)<\/script>/);
    expect(data?.[1]).not.toMatch(/[<>&]/);
    expect(JSON.parse(data?.[1] ?? '').color.light['brand-solid']).toBe('#3346a8');
  });

  it('refuses at start, listing every problem: a missing mode, a missing token, a failed contrast', () => {
    const { contrast: _contrast, ...modes } = harbor.color;
    const { 'border-default': _border, ...light } = harbor.color.light;
    const broken = {
      ...harbor,
      color: { ...modes, light, dark: { ...harbor.color.dark, 'text-body': '#1a1a1a' } },
    } as Theme;
    let message = '';
    try {
      createUiServer({ ...options(), theme: broken });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^The studio cannot start with this theme \(\d+ problems\):/);
    expect(message).toContain('- contrast: mode is missing');
    expect(message).toContain('- light: border-default has no value');
    expect(message).toMatch(/- dark: text-body on surface-\w+ is [\d.]+:1, needs 4\.5:1/);
  });

  it('refuses what is not a theme at all, without a stack trace from the checks', () => {
    for (const theme of [{}, { color: 'blue' }, null] as unknown as Theme[])
      expect(() => createUiServer({ ...options(), theme })).toThrow(/not a theme like studioTheme/);
  });
});

describe('the new module places keep the trust rules', () => {
  const rail = [{ id: 'team', label: 'Team', source: '/host/team.js' }];
  it.each<HostPartSources>([
    { rail },
    { 'side:prototype': '/host/side.js' },
    { 'approve:release': '/host/release.js' },
    { 'card:server': '/host/server.js' },
  ])('needs signIn for %j', (hostParts) => {
    expect(() => createUiServer({ ...options(), hostParts })).toThrow('require signIn');
    expect(() => createUiServer({ ...options(), signIn, hostParts }).close()).not.toThrow();
  });
  it.each([
    'https://foreign.test/team.js',
    '//foreign.test/team.js',
    'team.js',
    '/\\foreign.test/team.js',
  ])('refuses a module that is not root-relative and same-origin: %s', (source) => {
    for (const hostParts of [
      { rail: [{ ...rail[0], source }] },
      { 'side:prototype': source },
      { 'approve:release': source },
      { 'card:server': source },
    ] as HostPartSources[])
      expect(() => createUiServer({ ...options(), signIn, hostParts })).toThrow();
  });
});
