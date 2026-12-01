import type { StudioAgentPanel } from '../types.ts';
import type { PanelMessage } from './panelLines.ts';

/** Turn facts and callbacks are supplied by the served container, or by a scene. */
export interface TurnControls {
  seconds?: number;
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
  };
}

export type ControlledAgent = StudioAgentPanel & { turn?: TurnControls; chatId?: string };

export type TurnMessage = PanelMessage & { detail?: string; failure?: boolean; sending?: boolean };
