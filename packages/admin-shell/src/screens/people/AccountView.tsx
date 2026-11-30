// One account: its facts, members and (when the product has them) profiles, then the product's tabs.
import type { AccountDetail } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import type { PeopleTab } from '../../admin-context.ts';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { KV } from '../../components/KV.tsx';
import { Panel } from '../../components/Panel.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { DetailTabs } from './DetailTabs.tsx';
import { useWord } from './labels.ts';
import { Section } from './Section.tsx';

export interface AccountViewProps {
  account: AccountDetail;
  /** The account's profiles, from the container; absent when the product has no profiles. */
  profiles?: ReactNode;
  /** The account's open inbox items, from the container. */
  inbox?: ReactNode;
  /** The product's tabs on an account. */
  tabs: readonly PeopleTab[];
  tab: string | undefined;
  onTab: (key: string | undefined) => void;
  /** Members whose address isn't confirmed, and resending their email check (v0.6, asks first). */
  emailCheck?: { unconfirmed: readonly string[]; onResend: (userId: string) => void };
}

export function AccountView({
  account,
  profiles,
  inbox,
  tabs,
  tab,
  onTab,
  emailCheck,
}: AccountViewProps) {
  const t = useT();
  const f = useFormat();
  const word = useWord();
  const notSet = t('admin.people.notSet');
  return (
    <DetailTabs
      id={account.id}
      label={t('admin.people.accounts.tabs')}
      tabs={tabs}
      tab={tab}
      onTab={onTab}
    >
      <Panel>
        <KV
          items={[
            [
              t('admin.people.field.displayId'),
              <span key="id" style={monoText}>
                {account.displayId}
              </span>,
            ],
            [t('admin.people.field.kind'), word('kinds', account.kind)],
            [t('admin.people.field.created'), f.dateTime(account.createdAt)],
            [t('admin.people.field.timeZone'), account.timeZone ?? notSet],
            [
              t('admin.people.field.language'),
              account.defaultLocale ? f.language(account.defaultLocale) : notSet,
            ],
          ]}
        />
      </Panel>
      <Section title={t('admin.people.accounts.members')}>
        <DataList
          label={t('admin.people.accounts.membersLabel')}
          cols={[
            { k: t('admin.people.field.name'), w: 'minmax(0,1.5fr)' },
            { k: t('admin.people.field.email'), w: 'minmax(0,2fr)' },
            { k: t('admin.people.field.role') },
            { k: t('admin.people.primary'), w: 'minmax(0,0.8fr)' },
          ]}
          rows={account.members.map((m) => ({
            id: m.userId,
            cells: [
              { v: m.name },
              emailCheck?.unconfirmed.includes(m.userId)
                ? {
                    v: `${m.email} ${t('admin.people.email.unconfirmed')}`,
                    el: (
                      <span style={emailCell}>
                        <span>{m.email}</span>
                        <Badge tone="attention">{t('admin.people.email.unconfirmed')}</Badge>
                        <Button
                          size="sm"
                          variant="secondary"
                          icon="mail"
                          onClick={() => emailCheck.onResend(m.userId)}
                        >
                          {t('admin.people.email.resend')}
                        </Button>
                      </span>
                    ),
                  }
                : { v: m.email },
              { v: word('memberRoles', m.role) },
              {
                v: m.isPrimary ? t('admin.people.primary') : '',
                ...(m.isPrimary
                  ? { el: <Badge tone="brand">{t('admin.people.primary')}</Badge> }
                  : {}),
              },
            ],
          }))}
          empty={t('admin.people.accounts.noMembers')}
        />
      </Section>
      {profiles && <Section title={t('admin.people.accounts.profiles')}>{profiles}</Section>}
      {inbox && <Section title={t('admin.people.accounts.inbox')}>{inbox}</Section>}
    </DetailTabs>
  );
}

const emailCell = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'var(--space-2)',
} as const;
