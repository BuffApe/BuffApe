// The ways to reach the people it found: which channels can send, how many of them agreed to
// each, and per person which channel they agreed to. Consent is always a person's: nothing here
// can record it. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { Chip } from '../../components/Chip.tsx';
import { Icon } from '../../components/Icon.tsx';
import type { IconName } from '../../components/icons.ts';
import { Meter } from '../../components/Meter.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { AssistantChannel, AssistantPerson } from './types.ts';

const CHANNEL_ICON: Record<string, IconName> = {
  email: 'mail',
  push: 'smartphone',
  sms: 'message-square',
};
const SHOWN = 4;
const plain = {
  margin: 0,
  padding: 0,
  listStyle: 'none',
  display: 'grid',
  gap: 'var(--space-4)',
} as const;

function ChannelRow({ channel, found }: { channel: AssistantChannel; found: number }) {
  const t = useT();
  const f = useFormat();
  const label = t('admin.assistant.channel.meter', {
    agreed: f.number(channel.agreed),
    found: f.number(found),
    channel: channel.label,
  });
  return (
    <li style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <span
        style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}
      >
        <Icon name={CHANNEL_ICON[channel.key] ?? 'send'} />
        <strong style={{ ...bodyText, color: 'var(--text-strong)' }}>{channel.label}</strong>
        {channel.canSend ? (
          <Badge tone="success" icon="circle-check">
            {t('admin.assistant.channel.canSend')}
          </Badge>
        ) : (
          <Badge tone="neutral" icon="circle-alert">
            {t('admin.assistant.channel.cannotSend')}
          </Badge>
        )}
      </span>
      {channel.canSend ? (
        <>
          <Meter value={channel.agreed} max={found} label={label} />
          <span style={bodyText}>{label}</span>
        </>
      ) : (
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{channel.note}</span>
      )}
    </li>
  );
}

function PersonRow({
  person,
  channels,
}: {
  person: AssistantPerson;
  channels: readonly AssistantChannel[];
}) {
  const t = useT();
  const agreed = channels.filter((c) => person.agreedTo.includes(c.key));
  return (
    <li style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
      <span style={{ ...bodyText, color: 'var(--text-strong)', minWidth: 'var(--space-20)' }}>
        {person.name}
      </span>
      {agreed.length === 0 ? (
        <Chip size="sm">{t('admin.assistant.person.none')}</Chip>
      ) : (
        agreed.map((c) => (
          <Chip key={c.key} size="sm" tone="success" icon="check">
            {c.label}
          </Chip>
        ))
      )}
    </li>
  );
}

export interface ChannelsProps {
  channels: readonly AssistantChannel[];
  people: readonly AssistantPerson[];
  found: number;
}

export function Channels({ channels, people, found }: ChannelsProps) {
  const t = useT();
  const more = found - Math.min(SHOWN, people.length);
  return (
    <Panel title={t('admin.assistant.channelsTitle', { count: found })}>
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        {t('admin.assistant.channelsHelp')}
      </span>
      <ul style={plain}>
        {channels.map((c) => (
          <ChannelRow key={c.key} channel={c} found={found} />
        ))}
      </ul>
      <details>
        <summary style={{ ...captionText, cursor: 'pointer' }}>
          {t('admin.assistant.peopleTitle')}
        </summary>
        <ul style={{ ...plain, gap: 'var(--space-2)', paddingBlockStart: 'var(--space-3)' }}>
          {people.slice(0, SHOWN).map((p) => (
            <PersonRow key={p.id} person={p} channels={channels} />
          ))}
          {more > 0 && (
            <li style={{ ...bodyText, color: 'var(--text-muted)' }}>
              {t('admin.assistant.peopleMore', { count: more })}
            </li>
          )}
        </ul>
      </details>
    </Panel>
  );
}
