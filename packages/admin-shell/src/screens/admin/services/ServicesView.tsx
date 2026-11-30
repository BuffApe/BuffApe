// Admin › Services (Owner only): the services of the features that are on, by channel, each with
// its status from the last test. A channel with nothing on says what happens to its messages: in
// production they fail; in development they go to the outbox or fake push. A service's note (SMTP:
// no delivery events) sits under its name. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { DataList } from '../../../components/DataList.tsx';
import { Page } from '../../../components/Page.tsx';
import { captionText } from '../../../components/styles.ts';
import { Section } from '../../people/Section.tsx';
import { LastTest, ServiceStatusBadge } from './status.tsx';
import { CHANNELS, missingFields, type ServiceChannel, type ServiceRow } from './types.ts';

export interface ServicesViewProps {
  services: readonly ServiceRow[];
  /** Production: a channel with nothing on fails its messages. */
  production: boolean;
  onOpen: (row: ServiceRow) => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the lists. */
  state?: ReactNode;
}

/** What happens to a channel's messages while none of its services is on. */
function NoneOn({ channel, production }: { channel: ServiceChannel; production: boolean }) {
  const t = useT();
  return (
    <Banner
      // With no sign-in service on, people still sign in with email; with no inbound source on, mail simply isn't received: nothing fails.
      tone={production && channel !== 'sign-in' && channel !== 'inbound' ? 'attention' : 'info'}
      title={t(`admin.services.noneOn.title.${channel}`)}
    >
      {t(`admin.services.noneOn.${production ? 'production' : 'development'}.${channel}`)}
    </Banner>
  );
}

/** A service's note under its name, as quiet as a failed test's reason beside it. */
const note = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

function ChannelList({
  channel,
  rows,
  production,
  onOpen,
}: {
  channel: ServiceChannel;
  rows: readonly ServiceRow[];
  production: boolean;
  onOpen: (row: ServiceRow) => void;
}) {
  const t = useT();
  const title = t(`admin.services.channel.${channel}`);
  return (
    <Section title={title}>
      {!rows.some((r) => r.on) && <NoneOn channel={channel} production={production} />}
      <DataList
        label={title}
        cols={[
          { k: t('admin.services.cols.service'), w: 'minmax(0,2fr)' },
          { k: t('admin.services.cols.status'), w: 'minmax(0,1.2fr)' },
          { k: t('admin.services.cols.test'), w: 'minmax(0,1.6fr)' },
          { k: t('admin.services.cols.action'), w: 'minmax(0,0.8fr)', end: true },
        ]}
        rows={rows.map((row) => {
          const name = t(row.label);
          const setUp = missingFields(row).length > 0;
          return {
            id: row.key,
            cells: [
              {
                v: name,
                el: row.note && (
                  <span style={{ display: 'flex', flexDirection: 'column' }}>
                    <span>{name}</span>
                    <span style={note}>{t(row.note)}</span>
                  </span>
                ),
              },
              { v: row.on ? 1 : 0, el: <ServiceStatusBadge row={row} /> },
              { v: row.lastTest?.at ?? '', el: <LastTest row={row} /> },
              {
                el: (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={setUp ? 'settings' : 'chevron-right'}
                    aria-label={t(
                      setUp ? 'admin.services.setUpNamed' : 'admin.services.openNamed',
                      { service: name },
                    )}
                    onClick={() => onOpen(row)}
                  >
                    {t(setUp ? 'admin.services.setUp' : 'admin.services.open')}
                  </Button>
                ),
              },
            ],
          };
        })}
      />
    </Section>
  );
}

export function ServicesView({ services, production, onOpen, notice, state }: ServicesViewProps) {
  const t = useT();
  return (
    <Page audit={false} title={t('admin.rail.services')} sub={t('admin.services.listSub')}>
      {notice}
      {state ??
        CHANNELS.map((channel) => {
          const rows = services.filter((s) => s.channel === channel);
          // A channel no feature that is on uses (push while it's off) isn't listed.
          return rows.length === 0 ? null : (
            <ChannelList
              key={channel}
              channel={channel}
              rows={rows}
              production={production}
              onOpen={onOpen}
            />
          );
        })}
    </Page>
  );
}
