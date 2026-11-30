import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { approvalHolds } from '@buffcore/contracts/approvals';
import { afterEach, expect, it, vi } from 'vitest';
import { checkPlaces, placesProblems } from './commands/check-places.ts';
import { approvePlaces, readPlaces } from './commands/extension/places-approval.ts';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import { brandHolds, brandPreview } from './commands/ui/brand-approval.ts';
import { releaseHolds } from './commands/ui/release-approval.ts';
import { commit, git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture } from './test/host-save-fixture.ts';
import { config, grant } from './test/places-fixture.ts';

const previousExit = process.exitCode;
afterEach(async () => {
  await clearHostSaves();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = previousExit;
});
const hostRule: HostApproval = async ({ artifact, viewer }) => ({
  allowed: true,
  approval: {
    kind: artifact.kind,
    rule: { kind: 'one', of: [viewer.email ?? viewer.name] },
    signatures: [
      {
        by: viewer.email ?? viewer.name,
        at: new Date().toISOString(),
        commit: artifact.commit,
        fingerprint: artifact.fingerprint,
      },
    ],
  },
});

it('a host one rule with no local rule does not create a local brand or release approval', async () => {
  const f = await hostSaveFixture(undefined, { approval: hostRule });
  const brand = await brandPreview(f.root);
  const response = await f.call('/api/approve', {
    kind: 'brand',
    direction: brand.direction,
    fingerprint: brand.fingerprint,
  });
  expect(response.status).toBe(201);
  expect(response.body).toMatchObject({ rule: { kind: 'one' } });
  expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
  expect(await brandHolds(f.root)).toBe(false);
  expect((await f.call('/api/approve', { kind: 'release' })).status).toBe(201);
  expect(releaseHolds(f.root)).toBe(false);
});

it('committed places with a host rule explain the product-rule mismatch and the existing fixing command', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = await hostSaveFixture(undefined, { approval: hostRule });
  config(f.root, { a: grant('x.example') });
  commit(f.root);
  expect(
    (await f.call('/api/approve', { kind: 'places', extension: 'a', host: 'x.example' })).status,
  ).toBe(201);
  expect((await f.call('/api/save', { step: 'plan' })).body).toMatchObject({ ok: true });
  const recorded = readPlaces(f.root).approvals[0];
  expect(recorded?.rule).toMatchObject({ kind: 'one' });
  if (!recorded) throw new Error('Missing host record');
  expect(approvalHolds(recorded, new Date())).toBe(true);
  const output = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = 0;
  await checkPlaces(f.root);
  expect(process.exitCode).toBe(1);
  expect(output.mock.calls.flat().join(' ')).toMatch(
    /a.*x.example.*different rule.*product’s rule.*ape extension approve-places/,
  );
  vi.stubEnv('LC_ALL', 'es');
  expect((await placesProblems(f.root)).join(' ')).toMatch(/regla distinta.*regla del producto/);
  // Keep the product's default and use its existing approval action; no second rule store.
  await approvePlaces(f.root, 'local@example.test');
  expect(await placesProblems(f.root)).toEqual([]);
  expect(existsSync(join(f.root, 'plan/approvals.md'))).toBe(false);
  expect(git(f.root, 'status', '--porcelain', '--', 'plan/places.json')).not.toBe('');
});
