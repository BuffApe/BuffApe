import './test/without-studio-lock.ts';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { boundaryFixture, grant, person } from './test/approval-boundary-fixture.ts';
import { cleanup } from './test/milestone-fixture.ts';
import { header, headers, message } from './test/milestone-refusal-fixture.ts';

afterEach(cleanup);

describe.each(['local', 'hosted'])('coding spawn (%s)', (mode) => {
  it.each(headers)('checks both scopes for header %s', async (_label, field, refused) => {
    for (const scope of ['main', 'checkout']) {
      const f = boundaryFixture();
      await writeAgentsFile(f.root, { default: 'claude', work: {}, level: 'guide' });
      const checkout = join(f.root, '.ape/worktrees/C-001');
      mkdirSync(checkout, { recursive: true });
      header(scope === 'main' ? f.root : checkout, field);
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        exitCode: null,
        kill: vi.fn(),
      }) as unknown as ChildProcess;
      const start = vi.fn(() => child);
      const engine = new ChatEngine(f.root, {
        start,
        stop: vi.fn(),
        detect: async () => [{ id: 'claude', state: 'ready' }],
        worktree: async () => checkout,
      });
      try {
        const chat = await engine.create({ page: 'work', work: 'coding', change: 'C-001' });
        const send = engine.send(
          chat.id,
          'Build',
          [],
          false,
          mode === 'hosted' ? person(grant) : undefined,
        );
        if (!refused) {
          await expect(send).resolves.toBe(true);
          expect(start).toHaveBeenCalledOnce();
        } else {
          await expect(send).rejects.toThrow(message);
          expect(start).not.toHaveBeenCalled();
          expect(engine.get(chat.id)?.messages.at(-1)?.text).toBe(message);
        }
      } finally {
        Object.assign(child, { exitCode: 0 });
        child.emit('close', 0);
        await engine.shutdown();
      }
    }
  });
});
