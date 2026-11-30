import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { literalProtection } from './commands/ui/autopilot-protection.ts';
import { t } from './commands/ui/save-messages.ts';
import { git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture } from './test/host-save-fixture.ts';

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(async () => {
  vi.unstubAllEnvs();
  await clearHostSaves();
});

async function committedConfig(source: string) {
  const f = await hostSaveFixture();
  f.put('buffcore.config.ts', source);
  git(f.root, 'add', 'buffcore.config.ts');
  git(f.root, 'commit', '-qm', 'Product config');
  return f;
}

it.each([
  ['no agents list', "export default { name: 'Fixture' };\n"],
  [
    'agents without protected',
    "import { defineProduct } from '@buffcore/config';\nexport default defineProduct({ name: 'Fixture', agents: { hidden: [], owners: [] } });\n",
  ],
])('a config with %s saves, and the config and written files stay protected', async (_, source) => {
  const f = await committedConfig(source);
  f.put('plan/brief.md', 'Brief');
  f.put('buffcore.config.ts', `${source}// edited\n`);
  f.put('.claude/settings.json', '{}');
  const preview = await f.call('/api/save', { step: 'brief' });
  expect(preview.body).toMatchObject({ ok: false, preview: ['plan/brief.md'] });
  expect(preview.body.candidates).toEqual(['plan/brief.md']);
  const head = f.head();
  const crafted = await f.call('/api/save', { step: 'brief', files: ['buffcore.config.ts'] });
  expect(crafted.body).toEqual({
    ok: false,
    detail: t('ui.save.protected', { files: '"buffcore.config.ts"' }),
  });
  expect(f.head()).toBe(head);
  const saved = await f.call('/api/save', {
    step: 'brief',
    files: preview.body.preview,
    fingerprint: preview.body.fingerprint,
  });
  expect(saved.body).toMatchObject({ ok: true, files: ['plan/brief.md'] });
  expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe(
    'plan/brief.md',
  );
});

it('refuses every save in person words when the committed list cannot be read', async () => {
  const f = await committedConfig(
    "const PROTECTED = ['/x'];\nexport default { agents: { protected: PROTECTED, hidden: [], owners: [] } };\n",
  );
  f.put('plan/brief.md', 'Brief');
  const head = f.head();
  const result = await f.call('/api/save', { step: 'brief' });
  expect(result.body).toEqual({ ok: false, detail: t('ui.save.protection') });
  expect(result.body.detail).not.toMatch(/merge|Autopilot/);
  expect(f.head()).toBe(head);
});

it('a fingerprint reviewed for one step never confirms another step', async () => {
  const f = await hostSaveFixture();
  f.put('design/theme.ts', 'Brand edit');
  const head = f.head();
  const brand = await f.call('/api/save', { step: 'brand', files: ['design/theme.ts'] });
  const release = await f.call('/api/save', {
    step: 'release',
    files: ['design/theme.ts'],
    fingerprint: brand.body.fingerprint,
  });
  expect(release.body).toMatchObject({ ok: false, preview: ['design/theme.ts'] });
  expect(release.body.fingerprint).not.toBe(brand.body.fingerprint);
  expect(f.head()).toBe(head);
  const saved = await f.call('/api/save', {
    step: 'brand',
    files: ['design/theme.ts'],
    fingerprint: brand.body.fingerprint,
  });
  expect(saved.body.ok).toBe(true);
  expect(git(f.root, 'log', '-1', '--format=%s')).toBe('brand: saved from the studio (1 file)');
});

it.each([
  ['export default {};', []],
  ["export default { name: 'x', features: [...base] };", []],
  ["export default { agents: { hidden: ['.env'] } };", []],
  ['export default { agents: policy };', undefined],
  ['export default { agents };', undefined],
  ['export default { ...base };', undefined],
  ['export default { [key]: value };', undefined],
  ['export default config;', undefined],
  ['export default wrap({});', undefined],
  ["export default { name: 'agents' };", undefined],
  ['export default {}; mutate();', undefined],
])('the save reads %s as %j; Autopilot never reads an absent list', (source, list) => {
  expect(literalProtection(source, [])).toEqual(list);
  expect(literalProtection(source)).toBeUndefined();
});
