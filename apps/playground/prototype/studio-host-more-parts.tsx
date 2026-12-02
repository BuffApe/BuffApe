// What a fictional host's modules draw at the new places, each from the subject its place passes;
// synthetic trusted nodes, with no module loading, routes or host actions.
import type { HostSubjects } from '@buffcore/contracts/workbench';
import type { ReactNode } from 'react';
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { bodyText, captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import type {
  HostPart,
  HostParts,
} from '../../../packages/admin-shell/src/workbench/app/places.ts';
import type { StudioHostMoreProps } from './studio-host-more-data.ts';
import { useHostMoreT } from './studio-host-more-words.ts';

const tap = () => {};
const line = { ...bodyText, margin: 0 } as const;

/** The parts a host's map gives the studio: its rail pages and, per moment, the place it fills. */
export function hostMoreParts({ moment, host, team }: StudioHostMoreProps): HostParts {
  const label = host.label;
  const pages: HostPart[] = host.rail.map(({ id }) => ({
    id: `rail:${id}`,
    draw: () => (id === 'team' ? <TeamPage team={team} /> : null),
  }));
  const at = (id: string, draw: HostPart['draw'], badge = true): HostPart[] => [
    { id, ...(badge ? { label } : {}), draw },
  ];
  return {
    page: pages,
    ...(moment === 'side' && {
      'side:prototype': at(
        'reviewers',
        (_s, _p, subject) => (
          <Reviewers host={label} subject={subject as HostSubjects['side:prototype']} />
        ),
        false,
      ),
    }),
    ...(moment === 'release' && {
      'approve:release': at('notes', (_s, _p, subject) => (
        <ReleaseNotes subject={subject as HostSubjects['approve:release']} />
      )),
    }),
    ...(moment === 'server' && {
      'card:server': at('backup', (_s, _p, subject) => (
        <Backup server={(subject as { name: string }).name} />
      )),
    }),
  };
}

function TeamPage({ team }: Pick<StudioHostMoreProps, 'team'>) {
  const t = useHostMoreT();
  return (
    <Page title={t('host.more.teamTitle')}>
      <Panel
        title={t('host.more.teamNote')}
        action={<Button onClick={tap}>{t('host.more.invite')}</Button>}
      >
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gap: 'var(--space-3)',
          }}
        >
          {team.map((member) => (
            <li
              key={member.name}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}
            >
              <span style={{ ...line, color: 'var(--text-strong)' }}>{member.name}</span>
              <Badge>{member.role}</Badge>
            </li>
          ))}
        </ul>
      </Panel>
    </Page>
  );
}

function Reviewers({ host, subject }: { host: string; subject: HostSubjects['side:prototype'] }) {
  const t = useHostMoreT();
  return (
    <Panel title={t('host.more.sideTitle')}>
      <span style={captionText}>{t('host.more.from', { host })}</span>
      <p style={line}>{t('host.more.sideNote', subject)}</p>
      <Button variant="secondary" onClick={tap}>
        {t('host.more.sideAction')}
      </Button>
    </Panel>
  );
}

function ReleaseNotes({ subject }: { subject: HostSubjects['approve:release'] }) {
  const t = useHostMoreT();
  return (
    <Stack>
      <strong style={{ ...line, color: 'var(--text-strong)' }}>
        {t('host.more.releaseTitle')}
      </strong>
      <p style={line}>{t('host.more.releaseNote', { release: subject.release })}</p>
    </Stack>
  );
}

function Backup({ server }: { server: string }) {
  const t = useHostMoreT();
  return <p style={line}>{t('host.more.serverNote', { server })}</p>;
}

const Stack = ({ children }: { children: ReactNode }) => (
  <div style={{ display: 'grid', gap: 'var(--space-1)' }}>{children}</div>
);
