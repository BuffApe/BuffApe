import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { builtPanelControls } from './studio-agent-controls.ts';
import { builtPanelLines } from './studio-agent-lines.ts';
import type { StudioDrawnProps } from './studio-drawn-view.tsx';
import { studioLater } from './studio-later-sample.ts';
import { studioSample } from './studio-sample.ts';

const signatures = {
  required: 2,
  signed: ['Ana'],
  waiting: ['Sam'],
  until: '2026-11-06T23:59:59Z',
};
const attachments = [
  { id: 'image', kind: 'image', name: 'brand-reference.png' },
  { id: 'voice', kind: 'voice', name: 'feedback.webm' },
] as const;

const states: readonly [string, string, StudioDrawnProps][] = [
  ['studio-agent-running', 'Working and Stop at the end of the chat', {}],
  ['studio-agent-queued', 'A message waiting for this turn', {}],
  ['studio-agent-sending', 'A message being stored', {}],
  ['studio-agent-failure-details', 'A failed turn with Details open', {}],
  ['studio-agent-stuck', 'Close the agent, then clear the turn', {}],
  ['studio-agent-cleared', 'Turn cleared and Send free again', {}],
  [
    'studio-agent-tools',
    'Agent tools: folded reads and commands',
    { builtPanel: builtPanelLines.tools },
  ],
  [
    'studio-agent-refused',
    'Agent tools: refused calls and their count',
    { builtPanel: builtPanelLines.refused },
  ],
  [
    'studio-agent-permission',
    'A read needs permission outside the studio',
    { builtPanel: builtPanelLines.permission },
  ],
  ['studio-agent-markdown', 'Agent Markdown: the safe subset', { panelLook: 'markdown' }],
  [
    'studio-agent-unready',
    'An agent is not ready: Agents and takeover before Send',
    { panelLook: 'unready' },
  ],
  ['studio-agent-failure', 'A failed turn: a sentence and raw Details', { panelLook: 'failure' }],
  ['studio-viewer', 'A host viewer: approval needs a right', { viewer: true }],
  ['studio-live-comment', 'A live comment: the canvas in plain words', { liveComment: true }],
  ['studio-reviewer', 'A reviewer: review and comment only', { reviewer: 'Sam' }],
  ['studio-viewer-brand', 'A host viewer: brand approval', { page: 'brand', viewer: true }],
  ['studio-viewer-merge', 'A host viewer: merge', { page: 'work', viewer: true }],
  ['studio-viewer-release', 'A host viewer: release', { page: 'release', viewer: true }],
  ['studio-viewer-settings', 'A host viewer: settings', { page: 'setup', viewer: true }],
  ['studio-attachments', 'Image and voice note before sending', { attachments }],
  [
    'studio-attachment-not-image',
    'An attachment is not an image',
    { attachments, attachmentError: 'notImage' },
  ],
  [
    'studio-attachment-too-many',
    'Too many attachments',
    { attachments, attachmentError: 'tooMany' },
  ],
  ['studio-brand-signatures', 'Brand: one of two signed', { page: 'brand', signatures }],
  ['studio-proto-signatures', 'Prototype: one of two signed', { signatures }],
];

for (const [key, , props] of states) {
  if (builtPanelControls[key]) props.builtControls = builtPanelControls[key];
}

export const studioDrawnScenes = states.map(([key, title, props]) => ({
  key,
  title,
  surface: 'admin',
  group: 'Workbench studio',
  view: 'StudioDrawn',
  props: { ...props, sample: studioSample, later: studioLater },
})) satisfies SceneInput<{ admin: typeof admin }>[];
