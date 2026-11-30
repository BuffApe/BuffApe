// Who can do what in an account (W9): its people, each with a role and the single rights they
// hold besides it; and its roles, each a set of actions, Owner holding every one. A person alone
// in the account holds every right, and the page says so. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Chip } from '../../components/Chip.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText } from '../../components/styles.ts';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import type { RightsData, RightsPerson, RightsRole, RightsTab } from './types.ts';
import { OWNER, useRightWords } from './words.ts';

export interface RightsViewProps extends RightsData {
  onTab: (tab: RightsTab) => void;
  /** Open a person's rights. */
  onPerson: (person: RightsPerson) => void;
  /** Open a role's actions; null makes a role of the account's own. */
  onRole: (role: RightsRole | null) => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** A sheet, or the question asked before a change. */
  overlay?: ReactNode;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-1)',
  minWidth: 0,
} as const;
const chips = { display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' } as const;

/** What a person can do besides their role: each single right and where it holds. */
function AlsoCan({ person, data }: { person: RightsPerson; data: RightsData }) {
  const t = useT();
  const words = useRightWords(data);
  if (!person.rights.length) return <span style={caption}>{t('admin.rights.onlyRole')}</span>;
  return (
    <span style={chips}>
      {person.rights.map((r) => (
        <Chip key={`${r.gives} ${r.part?.id ?? ''}`} size="sm">
          {words.right(r)}
        </Chip>
      ))}
    </span>
  );
}

function PeopleList({ onPerson, ...data }: RightsData & Pick<RightsViewProps, 'onPerson'>) {
  const t = useT();
  const words = useRightWords(data);
  return (
    <DataList
      label={t('admin.rights.tabs.people')}
      cols={[
        { k: t('admin.rights.cols.person'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.rights.cols.role'), w: 'minmax(0,1fr)' },
        { k: t('admin.rights.cols.also'), w: 'minmax(0,2.4fr)' },
        { k: t('admin.rights.cols.change'), w: 'minmax(0,0.9fr)', end: true },
      ]}
      rows={data.people.map((person) => ({
        id: person.userId,
        cells: [
          {
            v: person.name,
            el: (
              <span style={chips}>
                <span style={{ color: 'var(--text-strong)' }}>{person.name}</span>
                {person.userId === data.selfId && <Chip size="sm">{t('admin.rights.you')}</Chip>}
              </span>
            ),
          },
          {
            v: words.roleTitle(person.role),
            el: (
              <Chip size="sm" tone="brand">
                {words.roleTitle(person.role)}
              </Chip>
            ),
          },
          { el: <AlsoCan person={person} data={data} /> },
          {
            el: (
              <Button
                size="sm"
                variant="secondary"
                icon="sliders-horizontal"
                aria-label={t('admin.rights.changeNamed', { name: person.name })}
                onClick={() => onPerson(person)}
              >
                {t('admin.rights.change')}
              </Button>
            ),
          },
        ],
      }))}
      empty={t('admin.rights.noPeople')}
    />
  );
}

function RoleKind({ role }: { role: RightsRole }) {
  const t = useT();
  if (!role.preset) return <Badge tone="info">{t('admin.rights.kind.own')}</Badge>;
  if (role.edited) return <Badge tone="attention">{t('admin.rights.kind.changed')}</Badge>;
  return <Badge>{t('admin.rights.kind.preset')}</Badge>;
}

function RoleList({ onRole, ...data }: RightsData & Pick<RightsViewProps, 'onRole'>) {
  const t = useT();
  const f = useFormat();
  const words = useRightWords(data);
  return (
    <DataList
      label={t('admin.rights.tabs.roles')}
      cols={[
        { k: t('admin.rights.cols.role'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.rights.cols.gives'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.rights.cols.people'), w: 'minmax(0,0.8fr)' },
        { k: t('admin.rights.cols.change'), w: 'minmax(0,0.9fr)', end: true },
      ]}
      rows={data.roles.map((role) => ({
        id: role.key,
        cells: [
          {
            v: role.title,
            el: (
              <span style={stack}>
                <span style={{ color: 'var(--text-strong)' }}>{role.title}</span>
                <span style={chips}>
                  <RoleKind role={role} />
                </span>
              </span>
            ),
          },
          { v: words.holds(role) },
          { v: f.number(data.people.filter((p) => p.role === role.key).length) },
          role.key === OWNER
            ? { el: <Badge icon="lock">{t('admin.rights.ownerFixed')}</Badge> }
            : {
                el: (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="pencil"
                    aria-label={t('admin.rights.editNamed', { role: role.title })}
                    onClick={() => onRole(role)}
                  >
                    {t('admin.rights.edit')}
                  </Button>
                ),
              },
        ],
      }))}
    />
  );
}

export function RightsView({
  onTab,
  onPerson,
  onRole,
  notice,
  state,
  overlay,
  ...data
}: RightsViewProps) {
  const t = useT();
  const alone = data.people.length === 1;
  return (
    <Page
      audit={false}
      title={t('admin.rights.title')}
      sub={t('admin.rights.sub')}
      actions={
        data.tab === 'roles' && (
          <Button icon="plus" variant="secondary" onClick={() => onRole(null)}>
            {t('admin.rights.newRole')}
          </Button>
        )
      }
    >
      {notice}
      {alone && (
        <Banner tone="info" icon="shield-check" title={t('admin.rights.alone.title')}>
          {t('admin.rights.alone.body')}
        </Banner>
      )}
      <Tabs
        label={t('admin.rights.title')}
        tabs={[
          ['people', t('admin.rights.tabs.people')],
          ['roles', t('admin.rights.tabs.roles')],
        ]}
        value={data.tab}
        onChange={onTab}
      />
      {state ??
        (data.tab === 'people' ? (
          <PeopleList {...data} onPerson={onPerson} />
        ) : (
          <RoleList {...data} onRole={onRole} />
        ))}
      {overlay}
    </Page>
  );
}
