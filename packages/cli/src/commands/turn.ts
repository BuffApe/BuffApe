// `ape turn wait <chat|change>`: wait for a studio turn to end and say how it ended, from the same
// record the studio's chat view reads (chat/turn-fact.ts). Read-only; prints no more than that view.
import { type Chat, chatIdSchema, type TurnFact } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import type { Command } from 'commander';
import { en } from './turn.en.ts';
import { ChatStore } from './ui/chat/store.ts';
import { liveTurnFact, type OwnerChecks } from './ui/chat/turn-owner.ts';

const catalog = createI18n({
  catalogs: [
    {
      en,
      es: {
        'turn.unreadable': 'No se pudo leer el registro del chat.',
        'turn.missing': 'No existe ese chat o cambio.',
        'turn.none': 'Aún no se ha ejecutado ningún turno.',
        'turn.timeout': '--timeout es un número de segundos.',
        'turn.finished': 'terminado',
        'turn.stopped': 'detenido',
        'turn.failed': 'fallido',
        'turn.running': 'sigue en curso',
        'turn.unreadableOutcome': 'ilegible',
      },
    },
  ],
});
const t = (key: keyof typeof en) =>
  catalog.t(new Intl.NumberFormat().resolvedOptions().locale, key);

/** Exit codes: finished 0, failed 1, could not read 2, stopped 3, still running at the timeout 4. */
export const TURN_EXIT = { finished: 0, failed: 1, unreadable: 2, stopped: 3, running: 4 } as const;

export interface TurnWaitResult {
  ok: boolean;
  outcome: 'finished' | 'stopped' | 'failed' | 'running' | 'unreadable';
  chat?: string;
  change?: string;
  reason?: string;
  lastMessage?: string;
  startedAgent?: boolean;
  endedAt?: string;
  message?: string;
}

export interface TurnWaitDeps {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  intervalMs?: number;
  checks?: OwnerChecks;
}

/** A chat id reads that chat; a change id (C-001) reads that change's most recently active chat. */
function chatFor(store: ChatStore, target: string): Chat | undefined {
  if (/^C-\d{3,}$/.test(target)) {
    const last = (chat: Chat) => chat.messages.at(-1)?.at ?? '';
    return store
      .all()
      .filter((chat) => chat.change === target)
      .sort((a, b) => last(b).localeCompare(last(a)))[0];
  }
  return chatIdSchema.safeParse(target).success ? (store.get(target) ?? undefined) : undefined;
}

function result(chat: Chat, fact: TurnFact): TurnWaitResult {
  const outcome = fact.state === 'running' ? 'running' : (fact.how ?? 'failed');
  return {
    ok: outcome === 'finished',
    outcome,
    chat: chat.id,
    ...(chat.change ? { change: chat.change } : {}),
    ...(fact.reason ? { reason: fact.reason } : {}),
    ...(fact.lastMessage ? { lastMessage: fact.lastMessage } : {}),
    startedAgent: fact.startedAgent,
    ...(fact.endedAt ? { endedAt: fact.endedAt } : {}),
  };
}

/** Poll the record (bounded interval) until the turn ends or `timeoutMs` passes. */
export async function waitForTurn(
  root: string,
  target: string,
  timeoutMs: number,
  deps: TurnWaitDeps = {},
): Promise<TurnWaitResult> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const interval = Math.min(Math.max(deps.intervalMs ?? 1000, 50), 5000);
  const store = new ChatStore(root);
  const until = now() + timeoutMs;
  for (;;) {
    let chat: Chat | undefined;
    try {
      chat = chatFor(store, target);
    } catch {
      return { ok: false, outcome: 'unreadable', message: t('turn.unreadable') };
    }
    if (!chat) return { ok: false, outcome: 'unreadable', message: t('turn.missing') };
    const fact = await liveTurnFact(store, root, chat, deps.checks);
    if (!fact) return { ok: false, outcome: 'unreadable', chat: chat.id, message: t('turn.none') };
    const done = result(chat, fact);
    if (done.outcome !== 'running' || now() + interval > until) return done;
    await sleep(interval);
  }
}

export async function turnWait(
  target: string,
  options: { timeout?: string; json?: boolean },
  deps: TurnWaitDeps = {},
  root = process.cwd(),
): Promise<TurnWaitResult> {
  const seconds = options.timeout === undefined ? 600 : Number(options.timeout);
  const answer: TurnWaitResult = Number.isFinite(seconds)
    ? await waitForTurn(root, target, Math.max(0, seconds) * 1000, deps)
    : ({
        ok: false,
        outcome: 'unreadable',
        message: t('turn.timeout'),
      } satisfies TurnWaitResult);
  process.exitCode = TURN_EXIT[answer.outcome];
  if (options.json) process.stdout.write(`${JSON.stringify(answer, null, 2)}\n`);
  else {
    const outcome = t(
      answer.outcome === 'unreadable' ? 'turn.unreadableOutcome' : `turn.${answer.outcome}`,
    );
    console.log(answer.message ?? `${outcome}${answer.reason ? `: ${answer.reason}` : ''}`);
    if (answer.lastMessage) console.log(answer.lastMessage);
  }
  return answer;
}

export function addTurnCommand(program: Command): void {
  const turn = program.command('turn').description("A studio chat's turn");
  turn
    .command('wait <target>')
    .description(
      "Wait for the latest turn of a chat (its id) or of a change (C-001) to end, and say how: finished, stopped or failed, with the last message; from the studio's record",
    )
    .option(
      '--timeout <seconds>',
      'give up waiting after this long and report "still running"',
      '600',
    )
    .option(
      '--json',
      'the result as JSON; exit 0 finished, 1 failed, 2 could not read, 3 stopped, 4 still running',
    )
    .action(
      (target: string, options: { timeout?: string; json?: boolean }) =>
        void turnWait(target, options),
    );
}
