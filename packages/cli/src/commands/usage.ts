import { sampleEvents } from '@buffcore/analytics';
import { createI18n, matchLocale } from '@buffcore/i18n';
import type { Command } from 'commander';
import { communityHome } from '../community-home.ts';
import { readState } from '../community-state.ts';
import { flushUsage, offSwitches, type UsageOptions } from '../usage.ts';
import { forgetUsage, resetId, setUsage } from '../usage-actions.ts';
import { type LogEntry, readLog } from '../usage-log.ts';
import { BUFFCORE_RELEASE } from '../version.ts';
import { en } from './usage.en.ts';
import { es } from './usage.es.ts';

/**
 * `ape usage`: the answer and the log's last lines; `on | off | log | sample | reset-id | forget`
 * (C7). `on` and `forget` are the person's own act, like `ape letter`: nothing runs them on its own,
 * and `ape mcp` offers none of them.
 */

const messages = createI18n({ catalogs: [{ en, es }] });
export const t = (key: keyof typeof en, values?: Record<string, string>) =>
  messages.t(
    matchLocale(
      (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      messages.locales,
    ),
    key,
    values,
  );

export type UsageRun = UsageOptions & { print?: (line: string) => void };

const line = (entry: LogEntry) => {
  const { surface: _surface, ...rest } = entry.props as Record<string, unknown>;
  return t('usage.line', {
    at: entry.at,
    state: t(`usage.state.${entry.state}`),
    name: entry.name,
    props: Object.entries(rest)
      .map(([key, value]) => `${key}=${value}`)
      .join(' '),
  });
};

/** `ape usage`: the answer, any off switch, and the last ten entries. */
export function usageShow(run: UsageRun = {}): number {
  const { env = process.env, home, print = console.log } = run;
  const answer = readState(home).usage;
  print(t(answer === 'on' ? 'usage.answer.on' : answer ? 'usage.answer.off' : 'usage.answer.none'));
  const off = offSwitches(env);
  if (off.length) print(t('usage.switches', { switches: off.join(', ') }));
  return usageLog({ ...run, tail: 10 });
}

/** `ape usage log`: every entry kept, or JSON for an export. */
export function usageLog(run: UsageRun & { json?: boolean; tail?: number } = {}): number {
  const { home, print = console.log, json, tail } = run;
  const log = readLog(home).slice(-(tail ?? 0));
  if (json) print(JSON.stringify(log, null, 2));
  else if (!log.length) print(t('usage.empty'));
  else for (const entry of log) print(line(entry));
  return 0;
}

export function usageAnswer(answer: 'on' | 'off', run: UsageRun = {}): number {
  const print = run.print ?? console.log;
  setUsage(answer, run.home);
  print(t(answer === 'on' ? 'usage.turned.on' : 'usage.turned.off'));
  if (answer === 'on' && readState(run.home).forgetting) print(t('usage.forget.pending'));
  return 0;
}

export async function usageForget(run: UsageRun = {}): Promise<number> {
  const { env = process.env, print = console.log } = run;
  const result = await forgetUsage(run);
  if (result === 'forgotten') print(t('usage.forgotten'));
  else if (result === 'off') print(t('usage.forget.off'));
  else print(t('usage.forget.failed', { home: communityHome(env) ?? '' }));
  return result === 'forgotten' ? 0 : 1;
}

export function addUsageCommand(program: Command) {
  // What a command recorded leaves when it ends, best effort and briefly (only when sharing is on).
  program.hook('postAction', () =>
    flushUsage({}, 2000).then(
      () => undefined,
      () => undefined,
    ),
  );
  const usage = program
    .command('usage')
    .description(t('usage.help'))
    .action(() => {
      process.exitCode = usageShow();
    });
  usage
    .command('on')
    .description(t('usage.on.help'))
    .action(() => void usageAnswer('on'));
  usage
    .command('off')
    .description(t('usage.off.help'))
    .action(() => void usageAnswer('off'));
  usage
    .command('log')
    .description(t('usage.log.help'))
    .option('--json', t('usage.json'))
    .action((flags: { json?: boolean }) => void usageLog(flags));
  usage
    .command('sample')
    .description(t('usage.sample.help'))
    .action(() =>
      console.log(JSON.stringify(sampleEvents({ version: BUFFCORE_RELEASE }), null, 2)),
    );
  usage
    .command('reset-id')
    .description(t('usage.reset.help'))
    .action(() => {
      resetId();
      console.log(t('usage.reset'));
    });
  usage
    .command('forget')
    .description(t('usage.forget.help'))
    .action(async () => {
      process.exitCode = await usageForget();
    });
}
