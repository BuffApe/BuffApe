import { type HeartReply, heartApi, heartBody } from '@buffcore/contracts/workbench';
import { communityHome, repositoryUrl, signUp } from '../../community-home.ts';
import { type CommunityState, readState, updateState } from '../../community-state.ts';
import { track } from '../../usage.ts';
import { hostGit } from '../safe-git.ts';
import type { UiRoute } from './routes.ts';

/**
 * The heart's two routes (C4). Both read and write the per-person community state the `ape letter`
 * and `ape star` commands use, so an answer given in either place counts in both. Only the local
 * studio shows the heart: hosted, it is off and its writes are refused.
 */

export interface HeartOptions {
  env?: NodeJS.ProcessEnv;
  /** The config folder holding the local state (`configHome()` when absent). */
  home?: string;
  fetch?: typeof globalThis.fetch;
}

/** The heart's answers as `community_action` names them; the first win isn't one. */
const ACTIONS = { opened: 'heart_opened', star: 'star', letter: 'letter', win: null } as const;

const OFF: HeartReply = {
  on: false,
  star: false,
  letter: false,
  dot: false,
  email: '',
  repository: null,
};

/** What the heart still asks, from the saved answers. */
export function heartOf(state: CommunityState, email: string, home: string | null): HeartReply {
  const star = state.star === null;
  const letter = state.letter === null;
  if (!home || !(star || letter)) return OFF;
  return {
    on: true,
    star,
    letter,
    dot: state.firstWin !== null && !state.heartOpened,
    email,
    repository: repositoryUrl(),
  };
}

/** The person's git email, the letter field's first value; empty when unset or unreadable. */
async function gitEmail(root: string): Promise<string> {
  try {
    return (await hostGit(root, ['config', 'user.email'], { timeout: 2000 })).trim();
  } catch {
    return '';
  }
}

export function heartRoutes(root: string, options: HeartOptions = {}): UiRoute[] {
  const { env = process.env, home } = options;
  const reply = async (state: CommunityState) =>
    heartOf(state, state.letter === null ? await gitEmail(root) : '', communityHome(env));
  return [
    {
      method: 'GET',
      path: heartApi,
      handle: async ({ hosted }) => ({
        status: 200,
        body: hosted ? OFF : await reply(readState(home)),
      }),
    },
    {
      method: 'POST',
      path: heartApi,
      right: 'settings',
      own: true,
      origin: true,
      handle: async ({ hosted, body }) => {
        if (hosted || !communityHome(env)) return { status: 409, body: OFF };
        const asked = heartBody.parse(await body());
        if (asked.action === 'letter') {
          const sent = await signUp(asked.email, 'studio', asked.locale, options);
          if (sent !== 'sent') return { status: 502, body: { error: sent } };
        } else
          updateState((state) => {
            if (asked.action === 'opened') state.heartOpened = true;
            if (asked.action === 'win') state.firstWin ??= new Date().toISOString();
            if (asked.action === 'star') state.star = 'done';
          }, home);
        const action = ACTIONS[asked.action];
        if (action) track('community_action', { action, surface: 'studio' }, options);
        return { status: 200, body: await reply(readState(home)) };
      },
    },
  ];
}
