import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';
import type { Approval } from '@buffcore/contracts/approvals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readVersions, recordVersion, versionSnapshot } from './commands/prototype/versions.ts';
import { hostGitArgs } from './commands/safe-git.ts';
import {
  brandResolver,
  hostedVersions,
  prototypeArtifact,
  releaseArtifact,
} from './commands/ui/approval-artifact.ts';
import { type ApprovalArtifact, judge } from './commands/ui/approval-authority.ts';
import { clearProducts, commit, product, put } from './test/autopilot-fixture.ts';
import { freshSnapshot } from './test/autopilot-snapshot.ts';

vi.mock('node:child_process', async (load) => {
  const actual = await load<typeof import('node:child_process')>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
beforeEach(() => {
  vi.mocked(execFileSync).mockImplementation(actual.execFileSync);
  vi.stubEnv('GIT_NO_LAZY_FETCH', '0');
});
afterEach(() => {
  vi.mocked(execFileSync).mockImplementation(actual.execFileSync);
  vi.unstubAllEnvs();
  clearProducts();
});

const artifact: ApprovalArtifact = {
  kind: 'brand',
  version: null,
  commit: 'b'.repeat(40),
  fingerprint: 'clear:fixture',
};
const approval: Approval = {
  kind: 'brand',
  signatures: [
    {
      by: 'Person',
      at: new Date().toISOString(),
      commit: 'a'.repeat(40),
      fingerprint: artifact.fingerprint,
    },
  ],
};
const context = {
  viewer: { name: 'Person', role: 'owner' as const, rights: 'all' as const },
  approval: vi.fn(async () => ({ allowed: true as const, approval })),
};

/** A call's own git arguments: safe-git.ts puts its settings first; a plain call has none. */
const SAFE = hostGitArgs([]);
const own = (args?: readonly string[]) =>
  args && SAFE.every((arg, index) => args[index] === arg) ? args.slice(SAFE.length) : args;

/** Inject an executor that really blocks; the production options must terminate its child. */
function hangingGit(command: string, skip = 0) {
  const observed: { options?: ExecFileSyncOptions; output?: string; code?: string } = {};
  vi.mocked(execFileSync).mockImplementation(((file, args, options) => {
    if (file !== 'git' || own(args)?.[0] !== command || skip-- > 0)
      return actual.execFileSync(file, args, options);
    observed.options = options;
    try {
      return actual.execFileSync(
        process.execPath,
        [
          '-e',
          'process.stdout.write(String(process.env.GIT_NO_LAZY_FETCH)); setInterval(() => {}, 1000)',
        ],
        {
          ...options,
          // Bound the regression run too, so the unfixed implementation cannot leave a child behind.
          timeout: options?.timeout ?? 4_000,
        },
      );
    } catch (error) {
      const failed = error as { code: string; stdout: string | Buffer };
      observed.code = failed.code;
      observed.output = String(failed.stdout);
      throw error;
    }
  }) as typeof execFileSync);
  return observed;
}

// A wall-clock cap is not part of verify (a busy PC fails it): APE_PERF=1 adds it. The bound
// verify holds is the terminating `timeout` option and the child's ETIMEDOUT.
const withinWhenPerf = (started: number) => {
  if (process.env.APE_PERF === '1') expect(performance.now() - started).toBeLessThan(3_000);
};

it.each(['ancestry', 'artifact', 'brand read'] as const)(
  'refuses a hanging %s git, with a timeout and lazy fetch disabled',
  async (door) => {
    const root = product();
    const observed = hangingGit(
      door === 'ancestry' ? 'merge-base' : door === 'artifact' ? 'rev-parse' : 'show',
    );
    const started = performance.now();
    const resolve =
      door === 'ancestry'
        ? () => artifact
        : door === 'artifact'
          ? () => releaseArtifact(root)
          : await brandResolver(root);
    await expect(judge(context, resolve, 'check', root)).resolves.toEqual({
      allowed: false,
      code: door === 'ancestry' ? 'approval_authority_invalid' : 'approval_artifact_changed',
    });
    withinWhenPerf(started);
    expect(observed.code).toBe('ETIMEDOUT');
    expect(observed.options?.timeout).toBe(2_000);
    expect(observed.output).toBe('1');
    expect(observed.options?.env?.GIT_NO_LAZY_FETCH).toBe('1');
  },
  10_000,
);

it.each([3, 4])(
  'refuses a git timeout at prototype recheck %i after a host grant',
  async (failOn) => {
    const root = product();
    put(
      root,
      'plan/changes/C-001-first.md',
      '---\nid: C-001\ntitle: First\nmilestone: M1\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nFirst.\n',
    );
    commit(root);
    freshSnapshot(root);
    commit(root);
    await recordVersion(root, 'C-001', 'Fixture');
    commit(root);
    const record = readVersions(root, 'C-001');
    let checks = 0;
    vi.mocked(execFileSync).mockImplementation(((file, args, options) => {
      if (
        file === 'git' &&
        own(args)?.[0] === 'rev-parse' &&
        args?.includes('--end-of-options') &&
        ++checks === failOn
      )
        throw Object.assign(new Error('git timed out'), { code: 'ETIMEDOUT' });
      return actual.execFileSync(file, args, options);
    }) as typeof execFileSync);
    const refusal = vi.fn();
    const host = {
      viewer: context.viewer,
      approval: async ({ artifact: current }: { artifact: ApprovalArtifact }) => ({
        allowed: true as const,
        approval: {
          kind: current.kind,
          signatures: [
            {
              by: 'Person',
              at: new Date().toISOString(),
              commit: current.commit,
              fingerprint: current.fingerprint,
            },
          ],
        },
      }),
    };
    await expect(hostedVersions(root, record, host, refusal)).resolves.toEqual(record);
    expect(checks).toBe(failOn);
    expect(refusal).toHaveBeenCalledWith('approval_artifact_changed');
  },
  20_000,
);

async function prototypeFixture() {
  const root = product();
  put(
    root,
    'plan/changes/C-001-first.md',
    '---\nid: C-001\ntitle: First\nmilestone: M1\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nFirst.\n',
  );
  commit(root);
  freshSnapshot(root);
  commit(root);
  await recordVersion(root, 'C-001', 'Fixture');
  commit(root);
  const record = readVersions(root, 'C-001');
  // Establish a valid artifact before injecting a failure into one of its reads.
  expect(prototypeArtifact(root, 'C-001', 1, true).kind).toBe('prototype');
  const host = {
    viewer: context.viewer,
    approval: vi.fn(async ({ artifact: current }: { artifact: ApprovalArtifact }) => ({
      allowed: true as const,
      approval: {
        kind: current.kind,
        signatures: [
          {
            by: 'Person',
            at: new Date().toISOString(),
            commit: current.commit,
            fingerprint: current.fingerprint,
          },
        ],
      },
    })),
  };
  return { root, record, host };
}

it.each(
  (['check', 'approve'] as const).flatMap((action) =>
    Array.from({ length: 7 }, (_, skip) => [action, skip] as const),
  ),
)(
  'refuses hosted prototype %s when snapshot git show %i hangs',
  async (action, skip) => {
    const { root, host } = await prototypeFixture();
    const observed = hangingGit('show', skip);
    const started = performance.now();
    await expect(
      judge(host, () => prototypeArtifact(root, 'C-001', 1, true), action, root),
    ).resolves.toEqual({
      allowed: false,
      code: 'approval_artifact_changed',
    });
    withinWhenPerf(started);
    expect(observed.code).toBe('ETIMEDOUT');
    expect(observed.options?.timeout).toBe(2_000);
    expect(observed.options?.env?.GIT_NO_LAZY_FETCH).toBe('1');
    expect(observed.output).toBe('1');
    expect(host.approval).not.toHaveBeenCalled();
  },
  20_000,
);

it('refuses a hosted version when its recorded snapshot git show hangs', async () => {
  const { root, record, host } = await prototypeFixture();
  const observed = hangingGit('show');
  const refusal = vi.fn();
  const started = performance.now();
  await expect(hostedVersions(root, record, host, refusal)).resolves.toEqual(record);
  withinWhenPerf(started);
  expect(observed.options?.timeout).toBe(2_000);
  expect(observed.output).toBe('1');
  expect(refusal).toHaveBeenCalledWith('approval_artifact_changed');
}, 20_000);

it('bounds every git call in valid recorded and latest authority snapshot reads', async () => {
  const { root, host } = await prototypeFixture();
  vi.mocked(execFileSync).mockClear();
  await expect(
    judge(host, () => prototypeArtifact(root, 'C-001', 1, true), 'approve', root),
  ).resolves.toMatchObject({
    allowed: true,
    approval: { kind: 'prototype' },
  });
  const calls = vi.mocked(execFileSync).mock.calls.filter(([file]) => file === 'git');
  expect(calls.filter(([, args]) => own(args)?.[0] === 'show')).toHaveLength(14);
  for (const [, , options] of calls) {
    expect(options?.timeout).toBe(2_000);
    expect(options?.env?.GIT_NO_LAZY_FETCH).toBe('1');
  }
});

it('runs local recorded and latest snapshot reads through safe-git.ts, with no time limit', async () => {
  const { root, record } = await prototypeFixture();
  const version = record.versions[0];
  if (!version) throw new Error('Missing fixture version');
  vi.mocked(execFileSync).mockClear();
  const saved = versionSnapshot(root, version.commit, version);
  const latest = versionSnapshot(root, 'HEAD');
  expect(saved.fingerprints).toEqual(latest.fingerprints);
  const calls = vi.mocked(execFileSync).mock.calls.filter(([file]) => file === 'git');
  expect(calls.filter(([, args]) => own(args)?.[0] === 'show')).toHaveLength(7);
  for (const [, args, options] of calls) {
    expect(options?.timeout).toBeUndefined();
    expect(own(args)).not.toBe(args);
    expect(options?.env?.GIT_NO_LAZY_FETCH).toBeUndefined();
  }
});
