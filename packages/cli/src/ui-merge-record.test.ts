import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type PendingMerge,
  readAutoChoices,
  readRecord,
  recordAutoChoice,
  updateRecord,
} from './commands/ui/autopilot-records.ts';
import { ask, settle } from './commands/ui/merge-record.ts';
import { clearProducts, git } from './test/autopilot-fixture.ts';
import { mergeFixture } from './test/merge-authority-fixture.ts';

afterAll(clearProducts);
const directory = (root: string) =>
  join(git(root, 'rev-parse', '--git-common-dir'), 'ape-autopilot');
const recordFile = (root: string) =>
  join(
    root,
    directory(root),
    `${createHash('sha256')
      .update(git(root, 'rev-parse', '--show-prefix'))
      .digest('hex')}.json`,
  );
const choice = (commit: string) => ({
  step: 'brand' as const,
  agent: 'codex',
  by: 'person@example.test',
  at: '2026-11-12T10:00:00.000Z',
  commit,
});
const claim = (f: { head: string; base: string }, revision: string): PendingMerge => ({
  change: 'C-001',
  head: f.head,
  askedAt: '2026-11-12T10:00:00.000Z',
  revision,
  main: f.base,
});
const lockOf = (root: string) => join(root, directory(root), 'ape-autopilot-record.lock');

describe('the one writer of the Autopilot record', { timeout: 30000 }, () => {
  it('a choice writer cannot overwrite what another process saved under the lock', async () => {
    const f = mergeFixture();
    const h1 = claim(f, 'one');
    expect(updateRecord(f.root, ask(undefined, h1))).toBe(true);
    const h2 = { ...h1, head: f.base, revision: 'two' };
    const saved = JSON.stringify({ choices: [], pending: [h2], outcomes: [] });
    // Another process: takes the lock, reads nothing, writes H2 after the choice writer has begun.
    const script = `
      const fs = require('node:fs');
      const [lock, file, saved] = process.argv.slice(1);
      fs.writeFileSync(lock, 'other-process', { flag: 'wx' });
      console.log('locked');
      setTimeout(() => {
        fs.writeFileSync(file + '.other', saved);
        fs.renameSync(file + '.other', file);
        fs.unlinkSync(lock);
      }, 400);`;
    const child = spawn(process.execPath, [
      '-e',
      script,
      lockOf(f.root),
      recordFile(f.root),
      saved,
    ]);
    await new Promise<void>((resolve) => child.stdout.once('data', () => resolve()));
    const finished = new Promise<void>((resolve) => child.once('close', () => resolve()));
    recordAutoChoice(f.root, choice(f.head));
    await finished;
    expect(readRecord(f.root)).toMatchObject({
      choices: [{ step: 'brand' }],
      pending: [{ head: h2.head, revision: 'two' }],
    });
    expect(existsSync(lockOf(f.root))).toBe(false);
  });
  it('replaces a lock its holder abandoned, after ten seconds, and never a fresh one', () => {
    const f = mergeFixture();
    updateRecord(f.root, () => undefined);
    writeFileSync(lockOf(f.root), 'crashed');
    const old = new Date(Date.now() - 11_000);
    utimesSync(lockOf(f.root), old, old);
    recordAutoChoice(f.root, choice(f.head));
    expect(readAutoChoices(f.root)).toHaveLength(1);
    expect(existsSync(lockOf(f.root))).toBe(false);
  });
  it('writes only when its pure function returns a record, and keeps the old format without a merge', () => {
    const f = mergeFixture();
    expect(updateRecord(f.root, () => undefined)).toBe(false);
    expect(existsSync(recordFile(f.root))).toBe(false);
    recordAutoChoice(f.root, choice(f.head));
    expect(JSON.parse(readFileSync(recordFile(f.root), 'utf8'))).toEqual([
      expect.objectContaining({ step: 'brand' }),
    ]);
  });
  it('a stale caller does nothing: ask and settle compare head and revision first', () => {
    const f = mergeFixture();
    const h1 = claim(f, 'one');
    const h2 = { ...h1, head: f.base, revision: 'two' };
    expect(updateRecord(f.root, ask(undefined, h1))).toBe(true);
    // A caller that saw nothing, or an older record, cannot replace H1.
    expect(updateRecord(f.root, ask(undefined, h2))).toBe(false);
    expect(updateRecord(f.root, ask(h1, h2))).toBe(true);
    // H1's late completion cannot clear or overwrite H2's wait, or write an outcome for it.
    const done = {
      change: 'C-001',
      head: h1.head,
      at: h1.askedAt,
      kind: 'refused' as const,
      code: 'late',
    };
    expect(updateRecord(f.root, settle(h1, done))).toBe(false);
    expect(readRecord(f.root)).toMatchObject({ pending: [{ head: h2.head }], outcomes: [] });
    expect(updateRecord(f.root, settle(h2, { ...done, head: h2.head }))).toBe(true);
    expect(readRecord(f.root)).toMatchObject({ pending: [], outcomes: [{ head: h2.head }] });
  });
  it('reads a legacy numeric revision as its string, compares it and replaces it correctly', () => {
    const f = mergeFixture();
    const legacy = {
      choices: [],
      pending: [
        {
          change: 'C-001',
          head: f.head,
          base: f.base,
          candidate: f.head,
          checks: [],
          askedAt: '2026-11-12T10:00:00.000Z',
          revision: 3,
          main: f.base,
        },
      ],
    };
    updateRecord(f.root, () => undefined);
    writeFileSync(recordFile(f.root), JSON.stringify(legacy));
    const seen = readRecord(f.root)?.pending[0];
    expect(seen).toEqual(claim(f, '3'));
    const next = claim(f, 'a7d0a0e5-6b8e-4c43-9a53-0e6ad1d2f9a1');
    // A caller that saw another revision cannot replace it; the legacy one can.
    expect(updateRecord(f.root, ask({ ...next, revision: '4' }, next))).toBe(false);
    expect(updateRecord(f.root, ask(seen, next))).toBe(true);
    expect(readRecord(f.root)?.pending).toEqual([next]);
    // A record written by this code holds the string and reads back the same.
    expect(JSON.parse(readFileSync(recordFile(f.root), 'utf8')).pending[0].revision).toBe(
      next.revision,
    );
    expect(readRecord(f.root)).toEqual(readRecord(f.root));
  });
});
