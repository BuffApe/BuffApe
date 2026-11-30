// One managed profile: its facts and settings (key and value), then the product's tabs.
import type { Profile } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import type { PeopleTab } from '../../admin-context.ts';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { KV } from '../../components/KV.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { DetailTabs } from './DetailTabs.tsx';
import { Section } from './Section.tsx';

export interface ProfileViewProps {
  profile: Profile;
  /** The product's tabs on a profile. */
  tabs: readonly PeopleTab[];
  tab: string | undefined;
  onTab: (key: string | undefined) => void;
  /** Opens the profile's account; a test profile has none. */
  onOpenAccount: (accountId: string) => void;
  /** Whether the profile is paused, and pausing or resuming it (v0.6, each asks first). */
  access?: { pausedAt: string | null; onPause: () => void; onResume: () => void };
}

/** A setting's value as text: strings as they are, everything else as JSON. */
const show = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

export function ProfileView({
  profile,
  tabs,
  tab,
  onTab,
  onOpenAccount,
  access,
}: ProfileViewProps) {
  const t = useT();
  const f = useFormat();
  const settings = Object.entries(profile.settings);
  return (
    <DetailTabs
      id={profile.id}
      label={t('admin.people.profiles.tabs')}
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
                {profile.displayId}
              </span>,
            ],
            [
              t('admin.people.field.name'),
              <span key="name" style={row}>
                {profile.displayName}
                {profile.isTest && <Badge tone="info">{t('admin.people.test')}</Badge>}
              </span>,
            ],
            [t('admin.people.field.language'), f.language(profile.locale)],
            [t('admin.people.field.created'), f.dateTime(profile.createdAt)],
            [
              t('admin.people.field.account'),
              profile.accountId ? (
                <Button
                  key="account"
                  size="sm"
                  variant="secondary"
                  icon="users"
                  onClick={() => onOpenAccount(profile.accountId as string)}
                >
                  {t('admin.people.profiles.openAccount')}
                </Button>
              ) : (
                t('admin.people.profiles.noAccount')
              ),
            ],
            ...(access
              ? [
                  [
                    t('admin.people.field.access'),
                    <span key="access" style={row}>
                      {access.pausedAt ? (
                        <Badge tone="attention" icon="pause">
                          {t('admin.people.profiles.pausedSince', {
                            date: f.dateTime(access.pausedAt),
                          })}
                        </Badge>
                      ) : (
                        <Badge tone="success">{t('admin.people.profiles.active')}</Badge>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={access.pausedAt ? 'play' : 'pause'}
                        onClick={access.pausedAt ? access.onResume : access.onPause}
                      >
                        {t(
                          access.pausedAt
                            ? 'admin.people.profiles.resume'
                            : 'admin.people.profiles.pause',
                        )}
                      </Button>
                    </span>,
                  ] as const,
                ]
              : []),
          ]}
        />
      </Panel>
      <Section title={t('admin.people.profiles.settings')}>
        <Panel>
          {settings.length === 0 ? (
            <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
              {t('admin.people.profiles.noSettings')}
            </span>
          ) : (
            <KV
              items={settings.map(
                ([key, value]) =>
                  [
                    key,
                    <span key={key} style={monoText}>
                      {show(value)}
                    </span>,
                  ] as const,
              )}
            />
          )}
        </Panel>
      </Section>
    </DetailTabs>
  );
}

const row = {
  display: 'inline-flex',
  flexWrap: 'wrap',
  gap: 'var(--space-2)',
  alignItems: 'center',
} as const;
