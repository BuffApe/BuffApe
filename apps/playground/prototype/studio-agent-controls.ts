import type { TurnMessage } from '../../../packages/admin-shell/src/workbench/studio/frame/panelControls.ts';

export interface PanelControlSample {
  name: string;
  messages: readonly TurnMessage[];
  running?: boolean;
  seconds?: number;
  sending?: boolean;
  queuedText?: string;
  unready?: boolean;
  stuck?: string;
  cleared?: boolean;
  detailsOpen?: boolean;
}

const name = 'Claude Code';
const messages: TurnMessage[] = [
  { from: 'you', text: 'Looks right. Make the prototype' },
  {
    from: 'agent',
    text: 'The welcome and the empty list are drawn; the notes list is next.',
    agent: name,
  },
];
const failure: TurnMessage[] = [
  { from: 'you', text: 'Make the prototype' },
  {
    from: 'system',
    text: 'Claude Code could not start. Check its installation in Agents.',
    detail: 'Error: spawn claude ENOENT\ncommand: claude --permission-mode acceptEdits',
    failure: true,
  },
  { from: 'system', text: '', agent: name, end: { seconds: 12, failed: true } },
];

/** Every untranslatable sample, including raw failure details, belongs to scene props. */
export const builtPanelControls: Record<string, PanelControlSample> = {
  'studio-agent-running': { name, messages, running: true, seconds: 46 },
  'studio-agent-queued': {
    name,
    messages,
    running: true,
    seconds: 46,
    queuedText: 'Keep the welcome to one line.',
  },
  'studio-agent-sending': {
    name,
    messages: [...messages, { from: 'you', text: 'And with no notes at all?' }],
    sending: true,
  },
  'studio-agent-failure': { name, messages: failure },
  'studio-agent-failure-details': { name, messages: failure, detailsOpen: true },
  'studio-agent-unready': { name, messages: [], unready: true },
  'studio-agent-stuck': {
    name,
    messages,
    running: true,
    stuck: 'The agent process cannot be identified.',
  },
  'studio-agent-cleared': { name, messages, cleared: true },
};
