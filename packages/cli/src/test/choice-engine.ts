import { type ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { AgentsFile, FoundAgent } from '@buffcore/contracts/workbench';
import { vi } from 'vitest';
import { writeAgentsFile } from '../commands/agents-file.ts';
import { ChatEngine } from '../commands/ui/chat/turn.ts';
import type { Start } from '../commands/ui/runner.ts';
import { promptText } from './prompt-text.ts';

export async function choiceEngine(
  sandbox: string,
  settings: Partial<AgentsFile> = {},
  found?: FoundAgent[],
) {
  const root = await mkdtemp(join(sandbox, 'product-'));
  const file: AgentsFile = { default: 'codex', work: {}, level: 'guide', ...settings };
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      windowsHide: true,
      stdio: 'pipe',
    });
  const save = async (values: Partial<AgentsFile>) => {
    await writeAgentsFile(root, { ...file, ...values });
    git('add', 'plan/agents.md');
    git('commit', '--allow-empty', '-qm', 'main choices');
  };
  git('init', '-qb', 'main');
  git('config', 'user.name', 'Person');
  git('config', 'user.email', 'person@example.test');
  git('config', 'core.hooksPath', '.no-hooks');
  await save(file);
  const children: ChildProcess[] = [];
  const announced = new WeakSet<ChildProcess>();
  const inputs: string[] = [];
  const prompts = new WeakMap<ChildProcess, () => string>();
  const start = vi.fn<Start>(() => {
    const stdin = new PassThrough();
    let input = '';
    stdin.on('data', (chunk) => {
      input += chunk.toString();
    });
    stdin.on('finish', () => inputs.push(promptText(input)));
    const child = Object.assign(new EventEmitter(), {
      stdin,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
      kill: vi.fn(),
    }) as unknown as ChildProcess;
    prompts.set(child, () => input);
    children.push(child);
    return child;
  });
  const engine = new ChatEngine(root, {
    start,
    detect: async () => found ?? [{ id: file.default, state: 'ready', version: '0.167.0' }],
  });
  const chat = await engine.create({ work: 'design', page: 'brand' });
  const launchId = () => {
    const child = children.at(-1);
    return /\bape-[a-f0-9]{32}\b/.exec((child && prompts.get(child)?.()) ?? '')?.[0];
  };
  const text = (value: string, agent = 'codex') => {
    const id = launchId();
    const reported = value.replace(/ape-choice:(?! turn=)/g, `ape-choice: turn=${id}`);
    const child = children.at(-1);
    if (child && !announced.has(child)) {
      announced.add(child);
      const start =
        agent === 'claude'
          ? { type: 'system', subtype: 'init' }
          : agent === 'opencode'
            ? { type: 'step_start' }
            : { type: 'turn.started' };
      child.stdout?.emit('data', Buffer.from(`${JSON.stringify(start)}\n`));
    }
    children.at(-1)?.stdout?.emit(
      'data',
      Buffer.from(
        `${JSON.stringify(
          agent === 'opencode'
            ? {
                type: 'text',
                part: { type: 'text', role: 'assistant', text: reported },
              }
            : agent === 'claude'
              ? {
                  type: 'assistant',
                  message: { role: 'assistant', content: [{ type: 'text', text: reported }] },
                }
              : {
                  type: 'item.completed',
                  item: { type: 'agent_message', text: reported },
                },
        )}\n`,
      ),
    );
  };
  const done = async () => {
    children
      .at(-1)
      ?.stdout?.emit('data', Buffer.from(`${JSON.stringify({ type: 'turn.completed' })}\n`));
    children.at(-1)?.emit('close', 0);
    await vi.waitFor(() => {
      if (engine.get(chat.id)?.state === 'running') throw new Error('running');
    });
  };
  const close = async () => {
    for (const child of children) child.emit('close', 1);
    await engine.shutdown();
  };
  return { root, engine, chat, start, children, inputs, text, done, close, save, launchId };
}
