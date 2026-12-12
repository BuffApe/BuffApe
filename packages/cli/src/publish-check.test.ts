// `ape publish check` against a product whose publish entry answers as given: a break exits 2
// naming each record, a clean check exits 0, a product without publish has nothing to check. (The
// check itself runs on a real database in packages/publish/src/check/.)
import type { App } from '@buffcore/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUBLISH_REFUSED, publishCheck } from './commands/publish-check.ts';

const NL = '\n';
const ITEM = '0190a8a0-0000-7000-8000-00000000000a';
const VERSION = '0190a8a0-0000-7000-8000-00000000000b';

const clean = {
  passed: true,
  release: 'abc123def456',
  checked: 4,
  upgraded: 1,
  usage: { note: 2 },
  failures: [],
  failing: 0,
  warnings: [],
  warned: 0,
};
const broken = {
  ...clean,
  passed: false,
  failing: 1,
  failures: [
    {
      itemId: ITEM,
      versionId: VERSION,
      kind: 'doc',
      key: 'docs-install',
      locale: 'en',
      path: '/docs/install',
      state: 'published',
      problems: [{ index: 2, type: 'callout', version: 1, problem: 'invalid_settings' }],
      fieldIssues: [],
      newer: false,
    },
  ],
};
const savedByNewer = {
  ...broken.failures[0],
  versionId: ITEM,
  path: '/docs/newer',
  problems: [{ index: 0, type: 'callout', version: 4, problem: 'newer_version' }],
  newer: true,
};

function product(entry?: { check?: unknown }) {
  const close = vi.fn(async () => {});
  const registries = new Map(entry ? [['publish.release', new Map([['publish', entry]])]] : []);
  const app = {
    composition: { registries },
    env: { APE_RELEASE: 'abc123def456' },
    ctx: () => ({}),
    close,
  };
  const lines: string[] = [];
  const deps = {
    root: '.',
    open: async () => app as unknown as App,
    log: (line: string) => lines.push(line),
    warn: (line: string) => lines.push(`! ${line}`),
  };
  return { deps, lines, close };
}

describe('ape publish check', () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

  it('exits non-zero on a break, naming each record, telling newer-saved from not upgradable', async () => {
    const check = vi.fn(async () => ({
      ...broken,
      failing: 2,
      failures: [...broken.failures, savedByNewer],
    }));
    const { deps, lines, close } = product({ check });
    await publishCheck({}, deps);
    expect(process.exitCode).toBe(PUBLISH_REFUSED);
    expect(check).toHaveBeenCalledWith({}, { release: 'abc123def456', acceptNewer: false });
    const out = lines.join(NL);
    expect(out).toContain(
      'Refused: 1 record version(s) were saved by a newer release of this product than abc123def456:',
    );
    expect(out).toContain('doc en /docs/newer (published');
    expect(out).toContain('To go back anyway, deploy with --accept-newer-content');
    expect(out).toContain('nothing is lost');
    expect(out).toContain('Refused: release abc123def456 can’t upgrade 1 record version(s):');
    expect(out).toContain(
      `doc en /docs/install (published, item ${ITEM}, version ${VERSION}): invalid_settings callout@1 #2`,
    );
    expect(out).toContain('Fix the block’s upgrade');
    expect(close).toHaveBeenCalled();
  });

  it('passes the owner’s acceptance through, and lists what it accepted', async () => {
    const check = vi.fn(async () => ({ ...clean, warned: 1, warnings: [savedByNewer] }));
    const { deps, lines } = product({ check });
    await publishCheck({ acceptNewerContent: true }, deps);
    expect(check).toHaveBeenCalledWith({}, { release: 'abc123def456', acceptNewer: true });
    expect(process.exitCode ?? 0).toBe(0);
    expect(lines.join(NL)).toContain('Accepted: 1 record version(s) saved by a newer release');
    expect(lines.join(NL)).toContain('doc en /docs/newer');
  });

  it('names a record of a kind this release lacks', async () => {
    const orphan = { ...savedByNewer, kind: 'retired', problems: [], unknownKind: true };
    const { deps, lines } = product({
      check: async () => ({ ...broken, failures: [orphan] }),
    });
    await publishCheck({}, deps);
    expect(lines.join(NL)).toContain('unknown_kind retired');
  });

  it('exits zero on a clean database', async () => {
    const { deps, lines } = product({ check: async () => clean });
    await publishCheck({}, deps);
    expect(process.exitCode ?? 0).toBe(0);
    expect(lines).toEqual([
      'Checked 4 record version(s) against release abc123def456: every one fits (1 will be upgraded as they are read and saved).',
    ]);
  });

  it('prints the result as JSON', async () => {
    const { deps, lines } = product({ check: async () => broken });
    await publishCheck({ json: true }, deps);
    expect(JSON.parse(lines[0] as string)).toMatchObject({ passed: false, failing: 1 });
    expect(process.exitCode).toBe(PUBLISH_REFUSED);
  });

  it('names a record without a path, and says how many more were not shown', async () => {
    const many = Array.from({ length: 51 }, () => ({ ...broken.failures[0], path: null }));
    const { deps, lines } = product({
      check: async () => ({ ...broken, failing: 51, failures: many }),
    });
    await publishCheck({}, deps);
    expect(lines.join(NL)).toContain('doc en - (published');
    expect(lines.join(NL)).toContain('…and 1 more.');
  });

  it('has nothing to check in a product without published content', async () => {
    const { deps, lines } = product();
    await publishCheck({}, deps);
    expect(process.exitCode ?? 0).toBe(0);
    expect(lines).toEqual(['This product has no published content: nothing to check.']);
  });
});
