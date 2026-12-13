import { createInterface } from 'node:readline/promises';
import { sampleEvents } from '@buffcore/analytics';
import { surfaceOf } from '../community-home.ts';
import type { UsageOptions } from '../usage.ts';
import { eventsListUrl, usageAskDue } from '../usage-ask.ts';
import { BUFFCORE_RELEASE } from '../version.ts';
import { t, usageAnswer } from './usage.ts';

/**
 * The usage question at the end of `ape create` (C8), for a person at a terminal only: both ends a
 * TTY, not an agent (`APE_SURFACE`), no answer yet and no off switch (CI is one). `y` answers like
 * `ape usage on`; `n` or Enter like `ape usage off`. `--json` never gets here.
 */

export interface TerminalAsk extends UsageOptions {
  input?: NodeJS.ReadableStream & { isTTY?: boolean };
  output?: NodeJS.WritableStream & { isTTY?: boolean };
}

/** The sample as aligned lines: `name  key=value …`. */
export function sampleLines(): string[] {
  const events = sampleEvents({ version: BUFFCORE_RELEASE });
  const width = Math.max(...events.map((event) => event.name.length));
  return events.map(
    ({ name, props }) =>
      `    ${name.padEnd(width)}  ${Object.entries(props)
        .map(([key, value]) => `${key}=${value}`)
        .join(' ')}`,
  );
}

export async function askUsageInTerminal(run: TerminalAsk = {}): Promise<void> {
  const { env = process.env, input = process.stdin, output = process.stdout } = run;
  if (!input.isTTY || !output.isTTY || surfaceOf(env) !== 'terminal' || !usageAskDue(run)) return;
  const url = eventsListUrl();
  const lines = [
    '',
    t('usage.ask.title'),
    t('usage.ask.why'),
    '',
    ...sampleLines(),
    '',
    t('usage.ask.log'),
    ...(url ? [t('usage.ask.list', { url })] : []),
    '',
  ];
  output.write(`${lines.join('\n')}\n`);
  const prompt = createInterface({ input, output });
  try {
    // Input that ends before an answer (a closed pipe, Ctrl+D) records nothing.
    const closed = new Promise<undefined>((done) => prompt.once('close', () => done(undefined)));
    const answer = await Promise.race([prompt.question(t('usage.ask.question')), closed]);
    if (answer === undefined) return;
    const reply = answer.trim().toLowerCase();
    const yes = ['y', 'yes', 's', 'si', 'sí'].includes(reply);
    usageAnswer(yes ? 'on' : 'off', { home: run.home, print: (line) => output.write(`${line}\n`) });
  } catch {
    // Input closed before an answer: nothing is recorded, and `ape create` still succeeds.
  } finally {
    prompt.close();
  }
}
