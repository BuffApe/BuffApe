import type { Attachment, Chat } from '@buffcore/contracts/workbench';
import type { Mark } from '../marks/marks.ts';
import type { StudioAgentPanel } from '../types.ts';
import type { PanelMessage } from './panelLines.ts';

/** Turn facts and callbacks are supplied by the served container, or by a scene. */
export interface TurnControls {
  seconds?: number;
  /** The running turn's plan, from the agent's own to-do list: the bar fills by it. */
  steps?: Chat['steps'];
  stuck?: string;
  cleared?: boolean;
  stopping?: boolean;
  unready?: boolean;
  sending?: boolean;
  blockingReason?: string;
  detailsOpen?: boolean;
  onStop?: (confirm?: boolean) => unknown;
  onWait?: () => void;
  onRetry?: () => unknown;
  onSkip?: () => unknown;
  /** An ordinary message to the agent, sent as the person: the refused call's two answers. */
  onSay?: (text: string) => unknown;
  onAgents?: () => void;
  /** A person's "Allow this folder" on the chat's notice at `at`; only with the settings right. */
  onAllowFolder?: (at: number) => Promise<true | string>;
  /** The phone platforms the studio reads (web is always on); absent when unknown. */
  platforms?: { ios: boolean; android: boolean };
  /** Opens Setup's platforms with these chosen; Setup still saves. */
  onPlatforms?: (wanted?: { ios: boolean; android: boolean }) => void;
  /** The paused turn's permission card, or its answer folded; only with the settings right. */
  ask?: {
    asking?: Asking;
    answered?: AnsweredAsk;
    /** True when the studio passed the answer on, or the refusal sentence. */
    onAnswer: (answer: AskAnswer) => Promise<true | string>;
  };
  save?: {
    onSave: () => Promise<void>;
    saving: boolean;
    result?: { count?: number };
  };
  composer?: {
    value: string;
    onChange: (text: string) => void;
    queued?: boolean;
    onQueue?: () => void;
    onUnqueue?: () => void;
    context?: string;
    focus?: number;
    /** The card of a message of marks while it waits for the turn to end. */
    card?: MarksCard;
    /** Sends one message of marks now, or queues it as one card while a turn runs. */
    onMarks?: (message: MarksMessage) => void;
  };
}

/** What the queued card of a message of marks shows. */
export interface MarksCard {
  change: string;
  version: string;
  marks: readonly Mark[];
  pictures: number;
}
/** One message for every mark: its words, a picture of each marked screen, and its card. */
export interface MarksMessage {
  text: string;
  attachments: readonly Attachment[];
  card: MarksCard;
  /** Called once it went: the sheet is cleared. */
  sent: () => void;
}

export type AskAnswer = 'once' | 'always' | 'deny';
export type Asking = NonNullable<Chat['asking']>;
/** A card the person answered: it folds to one line while the turn goes on. */
export interface AnsweredAsk {
  asking: Asking;
  answer: AskAnswer;
  /** The chat's length when answered: the studio's own line for the answer comes after it. */
  after: number;
}

export type ControlledAgent = StudioAgentPanel & { turn?: TurnControls; chatId?: string };

export type TurnMessage = PanelMessage & { detail?: string; failure?: boolean; sending?: boolean };
