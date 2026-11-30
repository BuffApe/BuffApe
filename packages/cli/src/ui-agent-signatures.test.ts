import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { approvalSchema, type PrototypeVersions } from '@buffcore/contracts/approvals';
import { afterAll, describe, expect, it } from 'vitest';
import { approveVersion, readVersions } from './commands/prototype/versions.ts';
import { brandFingerprint, signBrand } from './commands/ui/brand-approval.ts';
import { writeBrand } from './test/brand-fixture.ts';

const sandbox = resolve('.ape/u19-signatures');
mkdirSync(sandbox, { recursive: true });
const git = (root: string, args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const by = 'person@example.test';
const now = new Date('2026-11-06T12:00:00.000Z');
function fixture() {
  const root = mkdtempSync(join(sandbox, 'product-'));
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'user.email', by]);
  git(root, ['config', 'user.name', 'Person']);
  git(root, ['config', 'core.hooksPath', '.no-hooks']);
  git(root, ['commit', '--allow-empty', '-qm', 'fixture']);
  const commit = git(root, ['rev-parse', 'HEAD']);
  writeBrand(root);
  const record: PrototypeVersions = {
    change: 'C-001',
    versions: [
      {
        version: 1,
        commit,
        report: 'report',
        data: 'data',
        design: 'design',
        why: 'Fixture',
        at: now.toISOString(),
      },
    ],
  };
  mkdirSync(join(root, 'prototype/versions'), { recursive: true });
  const path = join(root, 'prototype/versions/C-001.json');
  writeFileSync(path, `${JSON.stringify(record)}\n`);
  return { root, commit, path };
}
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

describe('atomic studio attribution through the existing approval functions', () => {
  it('persists the prototype’s agent and person together, surviving a new reader', () => {
    const { root, commit } = fixture();
    const result = approveVersion(root, 'C-001', 1, by, now, undefined, 'codex');
    expect(result.approved?.approval.signatures).toEqual([
      {
        by,
        at: now.toISOString(),
        commit,
        fingerprint: 'report:data:design',
        agent: 'codex',
      },
    ]);
    expect(readVersions(root, 'C-001')).toEqual(result);
  });

  it('keeps the person’s prototype signature exactly as before', () => {
    const { root, commit } = fixture();
    const result = approveVersion(root, 'C-001', 1, by, now);
    expect(result.approved?.approval.signatures).toEqual([
      {
        by,
        at: now.toISOString(),
        commit,
        fingerprint: 'report:data:design',
      },
    ]);
    expect(readVersions(root, 'C-001')).toEqual(result);
    expect(() => approveVersion(root, 'C-001', 1, by, now)).toThrow();
  });

  it('never writes a person-only prototype approval when agent attribution is invalid', () => {
    const { root, path } = fixture();
    const original = readFileSync(path, 'utf8');
    expect(() => approveVersion(root, 'C-001', 1, by, now, undefined, '')).toThrow();
    expect(readFileSync(path, 'utf8')).toBe(original);
    expect(readVersions(root, 'C-001').approved).toBeUndefined();
  });

  it('persists the brand’s agent and person together, surviving a new reader', async () => {
    const { root, commit } = fixture();
    const result = await signBrand(root, 'neutral', by, commit, undefined, 'claude');
    expect(result.signatures).toEqual([
      expect.objectContaining({
        by,
        commit,
        agent: 'claude',
        fingerprint: await brandFingerprint(root, 'neutral'),
      }),
    ]);
    const saved = approvalSchema.parse(
      JSON.parse(readFileSync(join(root, 'design/approval.json'), 'utf8')),
    );
    expect(saved).toEqual(result);
  });

  it('keeps the person’s brand signature exactly as before', async () => {
    const { root, commit } = fixture();
    const result = await signBrand(root, 'neutral', by, commit);
    expect(Object.keys(result.signatures[0] ?? {}).sort()).toEqual([
      'at',
      'by',
      'commit',
      'fingerprint',
    ]);
    await expect(signBrand(root, 'neutral', by, commit)).rejects.toThrow();
  });

  it('never writes a person-only brand approval when agent attribution is invalid', async () => {
    const { root, commit } = fixture();
    const path = join(root, 'design/approval.json');
    await expect(signBrand(root, 'neutral', by, commit, undefined, '')).rejects.toThrow();
    expect(existsSync(path)).toBe(false);
  });
});
