import type { PanelMessage } from '../../../packages/admin-shell/src/workbench/studio/frame/panelLines.ts';

export type PanelLinesLook = 'markdown' | 'tools' | 'refused' | 'permission';
const author = 'Claude Code';
const you = (text: string): PanelMessage => ({ from: 'you', text });
const says = (text: string): PanelMessage => ({ from: 'agent', text, agent: author });
const tool = (
  verb: NonNullable<PanelMessage['tool']>['verb'],
  targets: string[],
  refused?: boolean,
): PanelMessage => ({
  from: 'system',
  text: targets.join(', '),
  agent: author,
  tool: { verb, targets, ...(refused ? { refused } : {}) },
});
const end = (seconds: number, refused?: number): PanelMessage => ({
  from: 'system',
  text: '',
  agent: author,
  end: { seconds, refused },
});
const reads = [
  'plan/brief.md',
  'plan/journeys.md',
  'design/DESIGN.md',
  'design/theme.ts',
  'prototype/scenes.ts',
  'apps/app/src/screens/NotesView.tsx',
];

/** D1's plain sample data travels in scene props; Markdown's sentence is translated by the view. */
export const builtPanelLines: Record<PanelLinesLook, readonly PanelMessage[]> = {
  markdown: [says(''), end(38)],
  tools: [
    you('Looks right. Make the prototype'),
    ...reads.map((path) => tool('read', [path])),
    tool('search', ['NoteCard']),
    tool('edit', ['apps/app/src/screens/NotesView.tsx']),
    tool('write', ['prototype/scenes.ts']),
    tool('ran', ['pnpm ape prototype snapshot --scene notes-list']),
    says(
      'Prototype v1 is ready: both apps on one store. Play the first journey and tell me what to change.',
    ),
    end(125),
  ],
  refused: [
    you('Record a version of v1'),
    tool('read', ['prototype/scenes.ts', 'design/theme.ts']),
    tool('write', ['prototype/scenes.ts']),
    tool('ran', ['git commit -m "chore(prototype): v1"'], true),
    tool('ran', ['rm -rf prototype/snapshots/old'], true),
    says('v1 is ready to record. Press Record version: it saves the files first.'),
    end(94, 2),
  ],
  permission: [
    you('Use the same panel as the reference product for the note card.'),
    tool('read', ['../reference/brief.md'], true),
    {
      from: 'system',
      text: '',
      agent: author,
      detail: JSON.stringify(
        { permissions: { additionalDirectories: ['C:/products/reference'] } },
        null,
        2,
      ),
      permission: {
        path: 'C:/products/reference',
        setting: 'permissions.additionalDirectories',
        file: '.claude/settings.local.json',
      },
    },
    end(20, 1),
  ],
};
