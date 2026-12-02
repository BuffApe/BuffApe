import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createI18n } from '@buffcore/i18n';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SaveResult, studioActions } from '../../app/actions.ts';
import type { SnapshotReply } from '../../app/prototype-snapshot.ts';
import { ServedPrototype } from '../../app/ServedPrototype.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { useReviewedSave } from './useReviewedSave.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
const base = resolve('.ape/fu35-ui-round2');
const roots: string[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
function fixture(locale = 'en') {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  roots.push(root);
  git(root, 'init', '-qb', 'main');
  git(root, 'config', 'user.name', 'Synthetic person');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  const put = (file: string, text = 'synthetic source') => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  put('.gitignore', '.ape/\n');
  put('a.ts', 'original');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixture');
  const head = git(root, 'rev-parse', 'HEAD');
  const actions = studioActions(vi.fn());
  const require = createRequire(resolve('package.json'));
  const loader = pathToFileURL(require.resolve('tsx/esm')).href;
  const entry = pathToFileURL(resolve('../cli/src/commands/ui/save-route.ts')).href;
  const script = join(root, '.git/save-fixture.mts');
  writeFileSync(
    script,
    `import { studioSave } from ${JSON.stringify(entry)};\nconsole.log(JSON.stringify(await studioSave(process.cwd(), JSON.parse(process.argv[2]))));\n`,
  );
  actions.save = vi.fn(
    (step, fingerprint, files) =>
      new Promise<SaveResult>((done, reject) => {
        execFile(
          process.execPath,
          ['--import', loader, script, JSON.stringify({ step, fingerprint, files })],
          { cwd: root, windowsHide: true, env: { ...process.env, LC_ALL: locale } },
          (error, stdout, stderr) => {
            if (error) reject(new Error(`${stdout}\n${stderr}`));
            else {
              try {
                done(JSON.parse(stdout) as SaveResult);
              } catch (error) {
                reject(error);
              }
            }
          },
        );
      }),
  );
  actions.run = vi.fn(async () => ({ ok: true }));
  let status: SnapshotReply['status'] = 'idle';
  let proof: SnapshotReply['proof'];
  let shots = 0;
  const reply = (): SnapshotReply => {
    const dirty = !!git(root, 'status', '--porcelain', '--', '.', ':(exclude)prototype/snapshots');
    if (
      proof &&
      (dirty ||
        git(
          root,
          'diff',
          '--name-only',
          proof.commit,
          'HEAD',
          '--',
          '.',
          ':(exclude)prototype/snapshots',
        ))
    ) {
      proof = undefined;
      status = 'idle';
    }
    return {
      status,
      source: {
        change: 'C-001',
        checkout: root,
        commit: git(root, 'rev-parse', 'HEAD'),
        dirty,
      },
      proof,
      recordable: !!proof && !git(root, 'status', '--porcelain', '--', 'prototype/snapshots/'),
    };
  };
  actions.snapshot = vi.fn(async (request) => {
    const before = reply();
    if (request.action === 'start' && !before.source.dirty) {
      const commit = git(root, 'rev-parse', 'HEAD');
      put(
        `prototype/snapshots/${++shots === 1 ? 'initial' : 'new'}/report.json`,
        '{"synthetic":true}',
      );
      status = 'passed';
      proof = { change: 'C-001', checkout: root, commit };
    }
    return reply();
  });
  return { root, put, head, actions };
}
afterEach(() => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

// Each save runs the real server code in a child process, which is slow when the PC is busy.
const slow = { timeout: 25_000 };
vi.setConfig({ testTimeout: 120_000 });

describe.each(['en', 'es'])('FU35 final save journeys (%s)', (locale) => {
  const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
  const recordLabel = locale === 'es' ? 'Registrar versión' : 'Record version';
  function Wrapper({ children }: { children: ReactNode }) {
    return <LoopLocale locale={locale}>{children}</LoopLocale>;
  }
  const click = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }));
  async function reviewAndSave(file: string) {
    const selected = await screen.findByRole(
      'checkbox',
      { name: new RegExp(file.replaceAll('.', '\\.')) },
      slow,
    );
    for (const checkbox of screen.getAllByRole('checkbox')) {
      if ((checkbox as HTMLInputElement).checked !== (checkbox === selected))
        fireEvent.click(checkbox);
    }
    await saveShown();
  }
  /** The list's one Save, once the ticked files' fingerprint is known. */
  async function saveShown() {
    const button = await screen.findByRole('button', { name: t('studio.save.confirm') }, slow);
    await waitFor(() => expect(button).toHaveProperty('disabled', false), slow);
    fireEvent.click(button);
  }
  it('saves newly generated snapshot files before the next Record', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const state = loopFacts();
    state.runs['version:C-001'] = {
      state: 'failed',
      output: 'The snapshot is stale: source changed.',
      summary: { key: 'refused' },
    };
    let versions = 0;
    f.actions.run = vi.fn(async (id) => {
      if (id === 'version:C-001') {
        versions++;
        return versions === 1
          ? { error: 'The snapshot is stale: source changed.' }
          : git(f.root, 'status', '--porcelain')
            ? { error: 'Commit first' }
            : { ok: true };
      }
      return { ok: true };
    });
    render(<ServedPrototype state={state} actions={f.actions} />, { wrapper: Wrapper });
    // The unsaved source lists its files by itself.
    await reviewAndSave('a.ts');
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: t('studio.loop.snapshot.take') })).toHaveProperty(
          'disabled',
          false,
        ),
      slow,
    );
    expect(versions).toBe(0);
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: t('studio.loop.snapshot.take') })).toHaveProperty(
          'disabled',
          false,
        ),
      slow,
    );
    click(t('studio.loop.snapshot.take'));
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', true),
      slow,
    );
    click(t('studio.loop.snapshot.save'));
    await reviewAndSave('prototype/snapshots/initial/report.json');
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', false),
      slow,
    );
    click(recordLabel);
    await waitFor(() => expect(versions).toBe(1), slow);
    click(t('studio.save.snapshot'));
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', true),
      slow,
    );
    click(t('studio.loop.snapshot.save'));
    await reviewAndSave('prototype/snapshots/new/report.json');
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', false),
      slow,
    );
    click(recordLabel);
    await waitFor(() => expect(versions).toBe(2), slow);
    expect(git(f.root, 'show', 'HEAD:prototype/snapshots/new/report.json')).toBe(
      '{"synthetic":true}',
    );
    expect(git(f.root, 'status', '--porcelain')).toBe('');
    expect(f.actions.run).not.toHaveBeenCalledWith('snapshot');
  });
  it('refuses a hook-changed staged tree, keeps Record blocked and saves the newly reviewed set', async () => {
    const f = fixture(locale);
    f.put('a.ts', 'reviewed source');
    f.put('.no-hooks/pre-commit', '#!/bin/sh\nprintf "formatted source" > a.ts\ngit add a.ts\n');
    chmodSync(join(f.root, '.no-hooks/pre-commit'), 0o755);
    // The product has committed its hook: the Save refuses a hooks folder that differs from HEAD.
    git(f.root, 'add', '.no-hooks/pre-commit');
    git(
      f.root,
      '-c',
      'core.hooksPath=',
      'commit',
      '-qm',
      'hook',
      '--only',
      '--',
      '.no-hooks/pre-commit',
    );
    const head = git(f.root, 'rev-parse', 'HEAD');
    render(<ServedPrototype state={loopFacts()} actions={f.actions} />, {
      wrapper: Wrapper,
    });
    // Unsaved scenes list their files by themselves, ticked.
    expect(await screen.findByRole('checkbox', { name: /a.ts/ }, slow)).toHaveProperty(
      'checked',
      true,
    );
    await saveShown();
    await screen.findByText(t('studio.save.state.changed'), {}, slow);
    const save = vi.mocked(f.actions.save);
    const sent = save.mock.calls.findIndex(([, proof]) => proof);
    const firstFingerprint = save.mock.calls[sent]?.[1];
    const refused = await save.mock.results[sent]?.value;
    expect(refused).toMatchObject({
      ok: false,
      changed: ['a.ts'],
      preview: ['a.ts'],
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    // The refusal hands back the fingerprint of the set that was reviewed (as a held save does), so it
    // can never authorize the bytes the hook produced; the fresh review below gets its own.
    expect(refused?.fingerprint).toBe(firstFingerprint);
    expect(refused?.commit).toBeUndefined();
    expect(refused?.detail).toContain(
      locale === 'es' ? 'cambi\u00f3 estos archivos' : 'check changed these files',
    );
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(f.root, 'show', 'HEAD:a.ts')).toBe('original');
    expect(screen.queryByText(t('studio.save.state.saved'))).toBeNull();
    expect(screen.queryByText(t('studio.save.state.recovery'))).toBeNull();
    expect(f.actions.run).not.toHaveBeenCalledWith('version:C-001');
    // The new list's own fingerprint is asked by itself, so one more Save can commit it.
    const button = screen.getByRole('button', { name: t('studio.save.confirm') });
    await waitFor(() => expect(button).toHaveProperty('disabled', false), slow);
    const calls = vi.mocked(f.actions.save).mock.calls.length;
    expect(calls).toBe(sent + 2);
    expect(screen.getByText(t('studio.save.reviewWhy'))).toBeTruthy();
    expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', true);
    click(recordLabel);
    await act(async () => {});
    expect(vi.mocked(f.actions.save).mock.calls.length).toBe(calls);
    expect(f.actions.run).not.toHaveBeenCalledWith('version:C-001');
    // The formatted bytes have their own fingerprint before the one more Save.
    const reviewed = await save.mock.results.at(-1)?.value;
    expect(reviewed?.preview).toEqual(['a.ts']);
    expect(reviewed?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(reviewed?.fingerprint).not.toBe(firstFingerprint);
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(head);
    expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', true);
    click(t('studio.save.confirm'));
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: t('studio.loop.snapshot.take') })).toHaveProperty(
          'disabled',
          false,
        ),
      slow,
    );
    expect(save.mock.calls.at(-1)).toEqual(['prototype', reviewed?.fingerprint, ['a.ts'], 'C-001']);
    expect(await save.mock.results.at(-1)?.value).toMatchObject({ ok: true, files: ['a.ts'] });
    expect(git(f.root, 'rev-parse', 'HEAD^')).toBe(head);
    expect(git(f.root, 'diff', '--name-only', head, 'HEAD')).toBe('a.ts');
    expect(git(f.root, 'show', 'HEAD:a.ts')).toBe('formatted source');
    expect(git(f.root, 'status', '--porcelain')).toBe('');
    expect(f.actions.run).not.toHaveBeenCalledWith('version:C-001');
    click(t('studio.loop.snapshot.take'));
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', true),
      slow,
    );
    click(t('studio.loop.snapshot.save'));
    await reviewAndSave('prototype/snapshots/initial/report.json');
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', false),
      slow,
    );
    click(recordLabel);
    await waitFor(() => expect(f.actions.run).toHaveBeenCalledWith('version:C-001'), slow);
    expect(f.actions.run).toHaveBeenCalledTimes(1);
  });
  it('can reload an empty changed preview and review replacement files', async () => {
    const f = fixture();
    f.put('draft.ts');
    render(<ServedPrototype state={loopFacts()} actions={f.actions} />, { wrapper: Wrapper });
    expect(await screen.findByRole('checkbox', { name: /draft\.ts/ }, slow)).toHaveProperty(
      'checked',
      true,
    );
    const shown = await screen.findByRole('button', { name: t('studio.save.confirm') }, slow);
    await waitFor(() => expect(shown).toHaveProperty('disabled', false), slow);
    unlinkSync(join(f.root, 'draft.ts'));
    click(t('studio.save.confirm'));
    await screen.findByText(t('studio.save.state.changed'), {}, slow);
    expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: t('studio.save.confirm') })).toHaveProperty(
      'disabled',
      true,
    );
    f.put('replacement.ts');
    click(t('studio.save.reload'));
    await reviewAndSave('replacement.ts');
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: t('studio.loop.snapshot.take') })).toHaveProperty(
          'disabled',
          false,
        ),
      slow,
    );
    expect(f.actions.run).not.toHaveBeenCalled();
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: t('studio.loop.snapshot.take') })).toHaveProperty(
          'disabled',
          false,
        ),
      slow,
    );
    click(t('studio.loop.snapshot.take'));
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', true),
      slow,
    );
    click(t('studio.loop.snapshot.save'));
    await reviewAndSave('prototype/snapshots/initial/report.json');
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: recordLabel })).toHaveProperty('disabled', false),
      slow,
    );
    click(recordLabel);
    await waitFor(() => expect(f.actions.run).toHaveBeenCalledWith('version:C-001'), slow);
    expect(git(f.root, 'show', 'HEAD:replacement.ts')).toBe('synthetic source');
  });
  it('uses loading copy when reloading a previously known real file list', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const hook = renderHook(() => useReviewedSave(f.actions, 'brand', 'brand'), {
      wrapper: Wrapper,
    });
    await act(async () => hook.result.current.start());
    let pending = Promise.resolve();
    act(() => {
      pending = hook.result.current.start();
    });
    try {
      expect(hook.result.current.review?.phase).toBe('loading');
    } finally {
      await act(async () => pending);
    }
  });
});
