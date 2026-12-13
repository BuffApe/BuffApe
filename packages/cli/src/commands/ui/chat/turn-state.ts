import type { ChildProcess } from 'node:child_process';
import type { Chat, FoundAgent } from '@buffcore/contracts/workbench';
import type { AgentSettings } from '../../agents-file.ts';
import type { Repo } from '../../agents-verified.ts';
import type { MergeConfiguration } from '../merge-authority.ts';
import type { AgentTurn, Start, stopTree } from '../runner.ts';
import type { AcpRun } from './acp-launch.ts';
import type { ChatImage } from './defs.ts';
import type { findAgents } from './find.ts';
import type { FreshLooks } from './fresh.ts';
import type { Install } from './install.ts';
import type { TurnMigrations } from './migration-turn.ts';
import type { AskTurn } from './permission-ask.ts';
import type { TurnPerson } from './person.ts';
import type { TurnResult } from './stream.ts';
import type { TurnScene } from './turn-scenes.ts';
import type { TurnSelection } from './turn-selection.ts';
import type { ensureWorktree } from './worktree.ts';

export interface Active {
  chat: Chat;
  contained: boolean;
  tree: string;
  stopped: boolean;
  fallback: boolean;
  retryNotice?: Chat['messages'][number];
  accepted?: Chat['messages'][number];
  images: ChatImage[];
  person?: TurnPerson; // Private to this turn, including the host's opaque subject; never saved.
  startedAt?: number;
  firstMessage?: number;
  launched?: boolean;
  child?: ChildProcess;
  ending?: ChildProcess;
  install?: AbortController; // a Stop ends the worktree's install
  settings?: AgentSettings;
  found?: readonly FoundAgent[];
  selection?: TurnSelection;
  /** The language the person reads the studio in, from their send: the agent answers in it. */
  locale?: string;
  /** The prototype scenes this turn changed, linked from its end. */
  scenes?: TurnScene[];
  /** The launch's permission card, while its permission tool can ask; private, never saved. */
  asks?: AskTurn;
  /** An ACP turn's studio side (acp-launch.ts), from its preparation until it settles. */
  acp?: AcpRun;
  /** Told when the turn ends, to start a fresh agent's review of the step or send its findings. */
  fresh?: Pick<FreshLooks, 'afterTurn'> & Partial<Pick<FreshLooks, 'ended'>>;
  /** The send was a finding the person took from that review: this turn starts no new one. */
  fromFresh?: boolean;
  /** Autopilot's fix turn: the person's open questions wait on unless it asks its own. */
  keepQuestions?: boolean;
  /** The studio's one request to write the last turn's lines again in plain words: never checked. */
  again?: boolean;
  /** This turn's questions or choices had words the person may not know: the request to send. */
  plainAgain?: string;
}
export interface ChatEngineOptions extends MergeConfiguration {
  start?: Start;
  stop?: typeof stopTree;
  detect?: typeof findAgents;
  worktree?: typeof ensureWorktree;
  install?: Install;
  environment?: NodeJS.ProcessEnv;
  migrations?: TurnMigrations;
  /** The studio's fresh turns: a review after a planning step's turn writes its files. */
  fresh?: FreshLooks;
  /** The repository, found once at studio start for the ACP turns' checks (`studioRepo`). */
  repo?: Repo;
}

/** Permission answers are ordinary sends; a notice belongs only to the agent that asked. */
export function turnContext({ chat, person, firstMessage, retryNotice }: Active): AgentTurn {
  const previous = chat.messages
    .slice(0, (firstMessage ?? chat.messages.length) - 1)
    .findLast((m) => m.from === 'you' || m.permission);
  return {
    chatId: chat.id,
    agent: chat.agent,
    purpose:
      previous?.permission && previous.agent === chat.agent
        ? 'permission'
        : chat.session && !retryNotice
          ? 'resume'
          : 'send',
    person,
  };
}

/** A turn whose process the studio lost, closed as failed. */
export const LOST_TURN: TurnResult = { code: 1, done: false, failed: true, signedOut: false };
