import type { ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { stopChild, stopProcesses } from '../commands/ui/chat/agent-process.ts';
import { recordTurn, treeBusy } from '../commands/ui/chat/orphans.ts';
import * as processModule from '../commands/ui/chat/process-facts.ts';
import { type ProcessIdentity, processFacts } from '../commands/ui/chat/process-facts.ts';
import { t } from '../commands/ui/chat/prompt.ts';
import { resolveShim } from '../commands/ui/chat/shims.ts';
import { ChatStore } from '../commands/ui/chat/store.ts';
import { ChatEngine } from '../commands/ui/chat/turn.ts';
import { stopTree } from '../commands/ui/runner.ts';
import {
  agentPid,
  cleanup,
  copyNode,
  crash,
  facts,
  fixture,
  launchStudio,
  sandbox,
  start,
  until,
} from './ui-chat-shim-fixture.ts';

describe.skipIf(process.platform !== 'win32')('Windows shim processes', () => {
  beforeAll(() => mkdirSync(sandbox, { recursive: true }));
  afterAll(() => {
    if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
    rmSync(sandbox, { recursive: true, force: true });
  }, 30000);

  it('recovers the real shim child after the studio and wrapper crash', async () => {
    const f = fixture();
    let agent: ProcessIdentity | undefined;
    let shell: ProcessIdentity | undefined;
    try {
      const saved = await launchStudio(f);
      await until(() => existsSync(f.ready));
      agent = await facts(agentPid(f.ready));
      shell = await facts(saved.pid);
      crash(shell.pid);
      expect(await processFacts(shell.pid)).toBeNull();
      expect(await processFacts(agent.pid)).toEqual(agent);
      const store = new ChatStore(f.root);
      const record = store.process(saved.id);
      expect(record).toMatchObject({ pid: agent.pid, shell });
      let allowStop = false;
      const stop = vi.fn((child: ChildProcess, group?: boolean, force?: boolean) => {
        if (allowStop) stopTree(child, group, force);
      });
      const restarted = new ChatEngine(f.root, { start: vi.fn(), detect: async () => [], stop });
      await until(() => stop.mock.calls.length > 0);
      expect(await treeBusy(restarted.store, f.root, f.root)).toBe(true);
      expect(restarted.get(saved.id)?.state).toBe('running');
      allowStop = true;
      await until(() => restarted.get(saved.id)?.state === 'failed');
      expect(await processFacts(agent.pid)).toBeNull();
      expect(await treeBusy(restarted.store, f.root, f.root)).toBe(false);
      expect(restarted.get(saved.id)?.messages.at(-1)?.text).toBe(t('chat.restarted'));
    } finally {
      if (!agent && existsSync(f.ready)) agent = await facts(agentPid(f.ready));
      if (shell) await cleanup(shell);
      if (agent) await cleanup(agent);
    }
  }, 60000);

  it.each(['exe', 'script'])(
    'starts a resolvable %s shim directly and records the target PID',
    async (kind) => {
      const f = fixture();
      const folder = join(f.bin, 'node_modules', 'fixture', 'bin');
      mkdirSync(folder, { recursive: true });
      const target = join(folder, kind === 'exe' ? 'agent.exe' : 'agent.cjs');
      let program = target;
      let args = ['-e', 'setInterval(() => {}, 1000)', '--', 'literal&argument'];
      if (kind === 'exe') {
        copyNode(target);
        writeFileSync(f.shim, '@echo off\r\n"%dp0%node_modules\\fixture\\bin\\agent.exe"   %*\r\n');
      } else {
        program = join(f.bin, 'node.exe');
        copyNode(program);
        copyFileSync(f.script, target);
        writeFileSync(
          f.shim,
          '@echo off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%node_modules\\fixture\\bin\\agent.cjs" %*\r\n',
        );
        args = ['--fixture', 'literal&argument'];
      }
      const child = start(f, args);
      const identity = await facts(child.pid as number);
      try {
        expect(child.spawnfile).toBe(program);
        expect(child.spawnargs.slice(1)).toEqual(kind === 'script' ? [target, ...args] : args);
        const store = new ChatStore(f.root);
        const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
        expect(await recordTurn(store, chat, child)).toBe(true);
        expect(store.process(chat.id)).toMatchObject(identity);
        expect(store.process(chat.id)).not.toHaveProperty('shell');
      } finally {
        await cleanup(identity);
      }
    },
    60000,
  );

  it('records an unresolved shim child and stops the live wrapper whole tree', async () => {
    const f = fixture();
    const child = start(f);
    const shell = await facts(child.pid as number);
    let agent: ProcessIdentity | undefined;
    try {
      const store = new ChatStore(f.root);
      const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
      expect(await recordTurn(store, chat, child)).toBe(true);
      await until(() => existsSync(f.ready));
      agent = await facts(agentPid(f.ready));
      expect(store.process(chat.id)).toMatchObject({ ...agent, shell });
      const stop = vi.fn(stopTree);
      await stopChild(child, stop);
      expect(stop.mock.calls[0]?.[0].pid).toBe(shell.pid);
      expect(await processFacts(agent.pid)).toBeNull();
    } finally {
      await cleanup(shell);
      if (!agent && existsSync(f.ready))
        agent = (await processFacts(agentPid(f.ready))) ?? undefined;
      if (agent) await cleanup(agent);
    }
  }, 60000);

  it('never records a wrapper as the agent when no child can be found', async () => {
    const f = fixture();
    writeFileSync(f.shim, '@echo off\r\nset /p input=\r\n');
    const child = start(f);
    const shell = await facts(child.pid as number);
    try {
      const store = new ChatStore(f.root);
      const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
      expect(await recordTurn(store, chat, child)).toBe(false);
      expect(store.process(chat.id)).toBeNull();
      expect(chat.messages.at(-1)?.text).toBe(t('chat.processUnknown'));
    } finally {
      await cleanup(shell);
    }
  }, 60000);

  it('records a direct executable without shell metadata', async () => {
    const f = fixture();
    const file = join(f.bin, 'claude.exe');
    copyNode(file);
    const child = start(f, ['-e', 'setInterval(() => {}, 1000)']);
    const identity = await facts(child.pid as number);
    try {
      const store = new ChatStore(f.root);
      const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
      expect(child.spawnfile).toBe(file);
      expect(await recordTurn(store, chat, child)).toBe(true);
      expect(store.process(chat.id)).toMatchObject(identity);
      expect(store.process(chat.id)).not.toHaveProperty('shell');
    } finally {
      await cleanup(identity);
    }
  }, 60000);

  it('holds a live studio turn after wrapper exit until Stop ends the real agent', async () => {
    const f = fixture();
    let allowStop = false;
    const stop = vi.fn((child: ChildProcess, group?: boolean, force?: boolean) => {
      if (allowStop) stopTree(child, group, force);
    });
    const launch = (await import('../commands/ui/chat/process.ts')).agentStart(f.root, f.env);
    const current = new ChatEngine(f.root, {
      start: launch,
      detect: async () => [{ id: 'claude', state: 'ready' }],
      stop,
    });
    const chat = await current.create({ work: 'loop', page: 'plan' });
    let agent: ProcessIdentity | undefined;
    let shell: ProcessIdentity | undefined;
    try {
      await current.send(chat.id, 'Work');
      agent = await facts(agentPid(f.ready));
      const record = current.store.process(chat.id) as { shell: ProcessIdentity };
      shell = record.shell;
      crash(shell.pid);
      await until(() => stop.mock.calls.some(([item]) => item.pid === agent?.pid));
      expect(current.get(chat.id)?.state).toBe('running');
      expect(await treeBusy(current.store, f.root, f.root)).toBe(true);
      allowStop = true;
      await current.stop(chat.id);
      await until(() => current.get(chat.id)?.state === 'idle');
      expect(await processFacts(agent.pid)).toBeNull();
      expect(current.store.process(chat.id)).toBeNull();
    } finally {
      allowStop = true;
      if (shell) await cleanup(shell);
      if (agent) await cleanup(agent);
    }
  }, 60000);

  it('rejects a shim target outside its folder or a missing target', () => {
    const f = fixture();
    writeFileSync(join(f.folder, 'outside.exe'), 'not an executable');
    writeFileSync(f.shim, '"%dp0%..\\outside.exe" %*\r\n');
    expect(resolveShim(f.shim)).toBeUndefined();
    writeFileSync(f.shim, '"%dp0%missing.exe" %*\r\n');
    expect(resolveShim(f.shim)).toBeUndefined();
  });

  it('re-proves both identities and never signals a reused wrapper PID', async () => {
    const record = {
      pid: 801,
      started: '1',
      owner: { pid: 900, started: '9' },
      shell: { pid: 802, started: '2' },
    };
    const read = vi
      .spyOn(processModule, 'currentFacts')
      .mockImplementation(async (identity) =>
        identity.pid === record.shell.pid ? { ...record.shell, started: '3' } : record,
      );
    const stop = vi.fn();
    await stopProcesses(record, stop);
    expect(stop).toHaveBeenCalledExactlyOnceWith({ pid: record.pid }, true, true);
    expect(read.mock.calls.every(([, fresh]) => fresh === true)).toBe(true);
  });

  it.each(['wrapped', 'direct'])(
    'synchronous exit handler stops a %s turn',
    async (kind) => {
      const f = fixture();
      if (kind === 'direct') {
        copyNode(join(f.bin, 'node.exe'));
        writeFileSync(f.shim, '"%_prog%" "%dp0%agent.cjs" %*\r\n');
      }
      let saved: { id: string; pid: number } | undefined;
      try {
        saved = await launchStudio(f, true);
        await until(() => existsSync(f.ready));
        const pid = agentPid(f.ready);
        expect(pid === saved.pid).toBe(kind === 'direct');
        expect(await processFacts(saved.pid)).toBeNull();
        expect(await processFacts(pid)).toBeNull();
      } finally {
        const ids = new Set([saved?.pid, existsSync(f.ready) ? agentPid(f.ready) : undefined]);
        for (const pid of ids) {
          if (!pid) continue;
          const identity = await processFacts(pid);
          if (identity) await cleanup(identity);
        }
      }
    },
    60000,
  );
});
