import { createI18n, matchLocale } from '@buffcore/i18n';
import type { Command } from 'commander';
import { communityHome, letterEmail, signUp, surfaceOf } from '../community-home.ts';
import { updateState } from '../community-state.ts';
import { track } from '../usage.ts';
import { en } from './community.en.ts';
import { es } from './community.es.ts';
import { addReportCommand } from './report.ts';
import { addUsageCommand } from './usage.ts';

/**
 * `ape letter <email> | no` and `ape star done | no`: the heart's two questions, answered in the
 * terminal (C4). Each is the person's or the agent's own act; nothing runs them on its own. The
 * answers go to the local state the studio's heart reads, so it stops asking too.
 */

const messages = createI18n({ catalogs: [{ en, es }] });
export const communityLocale = () =>
  matchLocale(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0],
    messages.locales,
  );
export const communityT = (key: keyof typeof en, values?: Record<string, string>) =>
  messages.t(communityLocale(), key, values);

export interface CommunityRun {
  env?: NodeJS.ProcessEnv;
  home?: string;
  fetch?: typeof globalThis.fetch;
  print?: (line: string) => void;
}

/** `ape letter`: exit 0 sent or declined, 1 when nothing was sent. */
export async function letter(answer: string, run: CommunityRun = {}): Promise<number> {
  const { env = process.env, home, print = console.log } = run;
  if (answer === 'no') {
    updateState((state) => {
      state.letter = 'declined';
    }, home);
    print(communityT('community.letter.no'));
    return 0;
  }
  if (!letterEmail.safeParse(answer).success) {
    print(communityT('community.letter.invalid', { email: answer }));
    return 1;
  }
  const result = await signUp(answer, surfaceOf(env), communityLocale(), run);
  if (result === 'sent') track('community_action', { action: 'letter' }, run);
  if (result === 'sent') print(communityT('community.letter.sent', { email: answer }));
  else if (result === 'off') print(communityT('community.off'));
  else print(communityT('community.letter.failed', { home: communityHome(env) ?? '' }));
  return result === 'sent' ? 0 : 1;
}

/** `ape star`: GitHub can't tell the studio, so the person's word is the record. */
export function star(answer: string, run: CommunityRun = {}): number {
  const { home, print = console.log } = run;
  if (answer !== 'done' && answer !== 'no') {
    print(communityT('community.answer', { wanted: 'done | no' }));
    return 1;
  }
  updateState((state) => {
    state.star = answer === 'done' ? 'done' : 'declined';
  }, home);
  if (answer === 'done') track('community_action', { action: 'star' }, run);
  print(communityT(answer === 'done' ? 'community.star.done' : 'community.star.no'));
  return 0;
}

export function addCommunityCommands(program: Command) {
  program
    .command('letter')
    .description(communityT('community.letter.help'))
    .argument('<email>', communityT('community.letter.arg'))
    .action(async (answer: string) => {
      process.exitCode = await letter(answer);
    });
  program
    .command('star')
    .description(communityT('community.star.help'))
    .argument('<answer>', communityT('community.star.arg'))
    .action((answer: string) => {
      process.exitCode = star(answer);
    });
  addUsageCommand(program);
  addReportCommand(program);
}
