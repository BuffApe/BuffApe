import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newerWaits } from './commands/prototype/supersede.ts';
import {
  approvedIn,
  approvedVersion,
  approveVersion,
  readVersions,
} from './commands/prototype/versions.ts';

/** Crash injection: the record's one write stops before its bytes are whole, or before the rename. */
const crash = vi.hoisted(() => ({ at: undefined as 'write' | 'rename' | undefined }));
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    writeFileSync: (...args: Parameters<typeof fs.writeFileSync>) => {
      if (crash.at === 'write' && String(args[0]).endsWith('.tmp')) {
        fs.writeFileSync(args[0], String(args[1]).slice(0, 40));
        throw new Error('crash');
      }
      return fs.writeFileSync(...args);
    },
    renameSync: (...args: Parameters<typeof fs.renameSync>) => {
      if (crash.at === 'rename') throw new Error('crash');
      return fs.renameSync(...args);
    },
  };
});

let root: string;
const people = ['a@example.test', 'b@example.test', 'c@example.test'];
const at = new Date('2026-11-03T12:00:00Z');
const later = new Date('2026-11-04T12:00:00Z');
const put = (name: string, text: string) => {
  mkdirSync(join(root, name, '..'), { recursive: true });
  writeFileSync(join(root, name), text);
};
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const saved = () => readFileSync(join(root, 'prototype/versions/C-012.json'), 'utf8');
const policy = (rule: unknown) =>
  put('plan/approvals.md', `---\n${JSON.stringify({ prototype: rule })}\n---\n`);
const sign = (version: number | undefined, by: string, now = at, agent?: string) =>
  approveVersion(root, 'C-012', version, by, now, undefined, agent);

beforeEach(() => {
  vi.stubEnv('LC_ALL', 'en');
  root = mkdtempSync(join(tmpdir(), 'ape-sp25-'));
  git('init', '-q', '-b', 'draft');
  git('config', 'core.autocrlf', 'false');
  put('fixture.txt', 'fixture');
  git('add', '.');
  git('-c', 'user.email=a@example.test', '-c', 'user.name=A', 'commit', '-qm', 'fixture');
  const commit = git('rev-parse', 'HEAD');
  put(
    'prototype/versions/C-012.json',
    JSON.stringify({
      change: 'C-012',
      versions: [1, 2, 3].map((version) => ({
        version,
        commit,
        report: `r${version}`,
        data: 'd',
        design: 's',
        why: 'Fixture',
        at: at.toISOString(),
      })),
    }),
  );
  policy({ kind: 'two', of: people });
  sign(1, people[0] as string);
  sign(1, people[1] as string);
});
afterEach(() => {
  crash.at = undefined;
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('a newer version replaces a held approval only once its own signatures hold', () => {
  it('keeps v1 in force for one v3 signature, then replaces it in one write and keeps it', () => {
    const held = readVersions(root, 'C-012').approved;
    const one = sign(3, people[2] as string);
    expect(one.approved).toEqual(held);
    expect(one.pending?.version).toBe(3);
    expect(one.pending?.approval.signatures.map((s) => s.by)).toEqual([people[2]]);
    expect(approvedVersion(root, 'C-012', at).version).toBe(1);
    expect(approvedIn(readVersions(root, 'C-012'), 'C-012', later).version).toBe(1);
    const two = sign(undefined, people[0] as string);
    expect(two.approved?.version).toBe(3);
    expect(two.approved?.approval.signatures.map((s) => s.by)).toEqual([people[2], people[0]]);
    expect(two.pending).toBeUndefined();
    expect(two.superseded).toEqual([held]);
    expect(approvedVersion(root, 'C-012', at).version).toBe(3);
    expect(JSON.parse(saved()).superseded).toEqual([held]);
  });

  it.each([
    ['a person the rule does not name', 'outsider@example.test', /not named/],
    ['the same person twice', 'c@example.test', /already signed/],
  ])('leaves v1 in force when the second signature is refused: %s', (_case, by, refusal) => {
    sign(3, people[2] as string);
    const bytes = saved();
    expect(() => sign(3, by)).toThrow(refusal);
    expect(saved()).toBe(bytes);
    expect(approvedVersion(root, 'C-012', at).version).toBe(1);
  });

  it('refuses an agent and an older version in fixed sentences (en, es), changing no byte', () => {
    sign(3, people[2] as string);
    const bytes = saved();
    expect(() => sign(3, people[0] as string, at, 'builder')).toThrow(
      'C-012 is approved at v1. Only a person can replace that approval.',
    );
    expect(() => sign(2, people[0] as string)).toThrow(
      'C-012 is approved at v1. Only the newest saved version, v3, can replace it.',
    );
    vi.stubEnv('LC_ALL', 'es');
    expect(() => sign(3, people[0] as string, at, 'builder')).toThrow(
      'C-012 está aprobado en v1. Solo una persona puede reemplazar esa aprobación.',
    );
    expect(() => sign(2, people[0] as string)).toThrow(
      'C-012 está aprobado en v1. Solo la versión guardada más reciente, v3, puede reemplazarlo.',
    );
    expect(saved()).toBe(bytes);
  });

  it("lapses a partial round when the rule's window closes, leaving v1 in force", () => {
    const record = JSON.parse(saved());
    const window = { kind: 'majority', of: people, by: '2026-11-03' };
    delete record.approved;
    put('prototype/versions/C-012.json', JSON.stringify(record));
    policy(window);
    sign(1, people[0] as string);
    sign(1, people[1] as string);
    sign(3, people[2] as string);
    const bytes = saved();
    expect(() => sign(3, people[0] as string, later)).toThrow(/deadline has passed/);
    expect(saved()).toBe(bytes);
    expect(approvedVersion(root, 'C-012', later).version).toBe(1);
    expect(readVersions(root, 'C-012').pending?.approval.signatures).toHaveLength(1);
  });

  it.each(['write', 'rename'] as const)(
    'a crash during the replacing write (%s) leaves the old record whole, never no approval',
    (step) => {
      sign(3, people[2] as string);
      const bytes = saved();
      crash.at = step;
      expect(() => sign(3, people[0] as string)).toThrow('crash');
      crash.at = undefined;
      expect(saved()).toBe(bytes);
      expect(approvedVersion(root, 'C-012', at).version).toBe(1);
      expect(readdirSync(join(root, 'prototype/versions'))).toEqual(['C-012.json']);
      expect(sign(3, people[0] as string).approved?.version).toBe(3);
      expect(approvedVersion(root, 'C-012', at).version).toBe(3);
    },
  );

  it('says why coding waits, counting once someone signed the newest version (en, es)', () => {
    const plain = { change: 'C-012', versions: [] };
    expect(newerWaits(plain, 3)).toBe('A newer version (v3) is recorded and waits for approval.');
    sign(3, people[2] as string);
    const record = readVersions(root, 'C-012');
    expect(newerWaits(record, 3)).toBe(
      'A newer version (v3) is recorded and waits for approval: 1 of 2 signed.',
    );
    vi.stubEnv('LC_ALL', 'es');
    expect(newerWaits(plain, 3)).toBe(
      'Hay una versión más reciente (v3) registrada que espera aprobación.',
    );
    expect(newerWaits(record, 3)).toBe(
      'Hay una versión más reciente (v3) registrada que espera aprobación: 1 de 2 firmaron.',
    );
  });

  it.each([
    { held: ['person', 'agent'], signer: 'agent', approved: 1 },
    { held: ['person', 'agent'], signer: 'person', approved: 3 },
    { held: ['agent'], signer: 'agent', approved: 3 },
  ])(
    'with no rule, $held held and $signer signing v3 leaves v$approved approved, as hosted',
    ({ held, signer, approved }) => {
      rmSync(join(root, 'plan/approvals.md'));
      const record = JSON.parse(saved());
      const signatures = held.map((kind, n) => ({
        by: people[n],
        at: at.toISOString(),
        commit: record.versions[0].commit,
        fingerprint: 'r1:d:s',
        ...(kind === 'agent' ? { agent: 'claude' } : {}),
      }));
      record.approved = { version: 1, approval: { kind: 'prototype', signatures } };
      put('prototype/versions/C-012.json', JSON.stringify(record));
      const agent = signer === 'agent' ? 'claude' : undefined;
      if (approved === 1)
        expect(() => sign(3, people[2] as string, at, agent)).toThrow(
          'C-012 is approved at v1. Only a person can replace that approval.',
        );
      else sign(3, people[2] as string, at, agent);
      expect(approvedVersion(root, 'C-012', at).version).toBe(approved);
    },
  );

  it('keeps a first approval unchanged: its signatures gather in approved, with no history', () => {
    const record = JSON.parse(saved());
    delete record.approved;
    put('prototype/versions/C-012.json', JSON.stringify(record));
    const first = sign(3, people[2] as string);
    expect(first.approved?.version).toBe(3);
    expect(first.pending).toBeUndefined();
    expect(first.superseded).toBeUndefined();
    expect(() => approvedVersion(root, 'C-012', at)).toThrow(/no approved/);
  });
});
