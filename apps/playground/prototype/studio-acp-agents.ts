// AC5: the Agents page with the three direct agents and the ones the person added, the
// sheets opened from its rows and the warning before adding one, wide and on a phone.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type { AcpSheet } from './studio-acp-agents-data.ts';

// A sheet's or a warning's sentences name its agent: the name is the scene's data (the snapshot's
// text check).
type Props = { sheet?: AcpSheet; name?: string; windows?: boolean; warn?: string; none?: boolean };

const looks: readonly [string, string, Props][] = [
  ['', 'the three direct agents and three added: ready, signed out, too old, not installed', {}],
  ['-none', 'nothing added yet: no .env sentence', { none: true }],
  [
    '-sheet-npm',
    'installing Cline (an npm command, then sign in)',
    { sheet: 'cline', name: 'Cline' },
  ],
  [
    '-sheet-docs',
    'installing Goose (no command: its docs page)',
    { sheet: 'goose', name: 'Goose' },
  ],
  [
    '-sheet-kiro-windows',
    'Kiro CLI on Windows (not available)',
    { sheet: 'kiro', name: 'Kiro CLI', windows: true },
  ],
  ['-sheet-update', 'updating Qwen Code (too old)', { sheet: 'qwen', name: 'Qwen Code' }],
  ['-add-warning', 'adding Amp (may act without asking)', { warn: 'Amp', name: 'Amp' }],
];

export const studioAcpAgentsScenes: SceneInput<{ admin: typeof admin }>[] = looks.flatMap(
  ([suffix, title, props]) =>
    (['', '-phone'] as const).map((phone) => ({
      key: `studio-acp-agents${suffix}${phone}`,
      title: `Agents over ACP · ${title}${phone ? ' · phone' : ''}`,
      surface: 'admin' as const,
      group: 'Studio, agents over ACP',
      view: 'StudioAcpAgents' as const,
      ...(phone ? { frame: 'phone' as const } : {}),
      props,
    })),
);
