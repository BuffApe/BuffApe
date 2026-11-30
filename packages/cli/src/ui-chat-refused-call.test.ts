import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Start } from './commands/ui/runner.ts';
import { clearProducts, git, product, put } from './test/autopilot-fixture.ts';
import { promptText } from './test/prompt-text.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// F98: Claude Code words its own refusal of a call ("Permission to use Bash has been denied"), and
// the studio cannot replace that text. What the agent is told about it is the studio's: only the
// CLI's own wording from before the call ran means this step refused it; a call that ran and
// failed, a person's decline or a safety rule keep their own cause.
const EXACT = {
  en: "If a tool result says “Permission to use Bash has been denied” or “Claude requested permissions to use Bash, but you haven't granted it yet”, this step refused that call before it ran: it was not run, it will not run and nobody will be asked. Tell the person the call was refused in this step, then carry on with what this step allows. If a tool result shows a call that ran and failed, or gives another reason (a person's decline, a rule that blocked it, an operating system permission error), keep that real cause and report it as it is.",
  es: "Si un resultado de herramienta dice “Permission to use Bash has been denied” o “Claude requested permissions to use Bash, but you haven't granted it yet”, este paso rechazó esa llamada antes de ejecutarla: no se ejecutó, no se ejecutará y no se le preguntará a nadie. Dile a la persona que la llamada se rechazó en este paso y sigue con lo que este paso permite. Si un resultado de herramienta muestra una llamada que sí se ejecutó y falló, o da otro motivo (el rechazo de una persona, una regla que la bloqueó, un error de permisos del sistema operativo), conserva esa causa real e infórmala tal como es.",
};
const HELD = {
  en: /held|hold|pending|approv|wait|queue/i,
  es: /retenid|pendiente|aprob|espera|cola/i,
};

// Every kind of chat a person can open: the Prototype refusal that started F98, then the coding
// steps, validation, the loop, and the Brief and Setup chats.
const CHATS: [string, Pick<Chat, 'work' | 'page'> & { change?: string }][] = [
  ['prototype', { work: 'design', page: 'prototype', change: 'C-007' }],
  ['coding', { work: 'coding', page: 'work', change: 'C-007' }],
  ['tests', { work: 'tests', page: 'work', change: 'C-007' }],
  ['fixes', { work: 'fixes', page: 'work', change: 'C-007' }],
  ['validation', { work: 'validation', page: 'work', change: 'C-007' }],
  ['loop', { work: 'loop', page: 'plan' }],
  ['brief', { work: 'planning', page: 'brief' }],
  ['setup', { work: 'loop', page: 'setup' }],
];

/** A product on main with an approved C-007. */
function changeProduct() {
  const root = product('auto');
  const at = '2026-11-03T12:00:00.000Z';
  const commit = 'a'.repeat(40);
  const version = { version: 1, commit, at, why: 'Fixture', report: 'r', data: 'd', design: 'e' };
  const signature = { by: 'fixture@example.test', at, commit, fingerprint: 'r:d:e' };
  put(
    root,
    'prototype/versions/C-007.json',
    JSON.stringify({
      change: 'C-007',
      versions: [version],
      approved: { version: 1, approval: { kind: 'prototype', signatures: [signature] } },
    }),
  );
  return root;
}

afterEach(() => vi.unstubAllEnvs());
afterAll(clearProducts);

/** The text of the one message the launched Claude reads on stdin (a fake process, no model). */
async function stdin(spec: (typeof CHATS)[number][1], locale: 'en' | 'es', session?: string) {
  vi.stubEnv('LC_ALL', locale);
  const root = changeProduct();
  let input = '';
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  child.stdin?.on('data', (chunk) => {
    input += chunk;
  });
  const start = vi.fn<Start>(() => child);
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
    worktree: async (base, change) => {
      const path = join(base, '.ape', 'worktrees', change);
      git(base, 'worktree', 'add', '-qb', `change/${change}-notes`, path);
      return path;
    },
  });
  try {
    const chat = await engine.create(spec);
    if (session) {
      const saved = engine.get(chat.id) as Chat;
      saved.session = session;
      engine.store.saveRetry(saved);
    }
    await engine.send(chat.id, 'Please go on.');
    expect(start).toHaveBeenCalledOnce();
    const args = (start.mock.calls[0] as Parameters<Start>)[0].args;
    expect(args.includes('--resume')).toBe(Boolean(session));
    child.emit('close', 1);
    return input;
  } finally {
    await engine.shutdown();
  }
}

describe('the words the agent gets for a call its step refuses', () => {
  for (const locale of ['en', 'es'] as const)
    for (const [kind, spec] of CHATS)
      for (const session of [undefined, 'session-1'])
        it(`reach Claude on stdin in a ${session ? 'resumed' : 'fresh'} ${kind} launch (${locale})`, async () => {
          const input = await stdin(spec, locale, session);
          // The CLI reads one stream-json user message; the sentence is a line of its text.
          expect(JSON.parse(input).type).toBe('user');
          const lines = promptText(input).split('\n');
          expect(lines.filter((line) => line === EXACT[locale])).toHaveLength(1);
          expect(EXACT[locale]).not.toMatch(HELD[locale]);
        });
});
