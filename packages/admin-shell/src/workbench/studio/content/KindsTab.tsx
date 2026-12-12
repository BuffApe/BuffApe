// The Kinds tab and a kind's page (P3 "Content: the Post kind"): its fields with where each comes
// from (every record's, the piece's, yours), where it lives (path, listed, feed, records), and who
// may do what, every row read from the composition, none written by hand.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { EmptyState } from '../../../components/states.tsx';
import { captionText, monoText } from '../../../components/styles.ts';
import { Foot, hairline, Mono, Stack, small, strong } from '../work/parts.tsx';
import { grid, UsageLine, usePieceName } from './parts.tsx';
import type { ContentField, ContentKind, ContentRole } from './types.ts';

const rows = { listStyle: 'none', margin: 0, padding: 0 } as const;
const row = {
  display: 'grid',
  gap: 'var(--space-1)',
  padding: 'var(--space-3) var(--space-4)',
  borderBlockStart: hairline,
} as const;

export function KindList({
  kinds,
  onOpen,
}: {
  kinds: readonly ContentKind[];
  onOpen: (kind: string) => void;
}) {
  const t = useT();
  const piece = usePieceName();
  if (!kinds.length) return <EmptyState title={t('studio.content.kind.none')} />;
  return (
    <div style={grid('18rem')}>
      {kinds.map((k) => (
        <Panel key={k.kind} title={<Mono>{k.kind}</Mono>}>
          <p style={small}>
            {t('studio.content.kind.sub', { piece: piece(k.piece), layout: k.layout })}
          </p>
          <Mono>{k.path}</Mono>
          <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end' }}>
            <UsageLine usage={k.usage} noun="record" />
            <Button variant="ghost" size="sm" icon="chevron-right" onClick={() => onOpen(k.kind)}>
              {t('studio.content.open')}
            </Button>
          </span>
        </Panel>
      ))}
    </div>
  );
}

function Field({ f }: { f: ContentField }) {
  const t = useT();
  return (
    <li style={row}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
        <code translate="no" style={{ ...monoText, color: 'var(--text-strong)' }}>
          {f.name}
        </code>
        <span style={small}>{t('studio.content.type', { type: f.type })}</span>
      </span>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
        <span style={small}>
          {f.need === 'default'
            ? t('studio.content.field.default', { value: f.default ?? '' })
            : t(`studio.content.field.${f.need}`)}
        </span>
        <Badge
          tone={f.origin === 'product' ? 'attention' : f.origin === 'piece' ? 'info' : 'neutral'}
        >
          {t(`studio.content.field.from.${f.origin}`)}
        </Badge>
      </span>
    </li>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <span style={captionText}>{label}</span>
      <span style={strong}>{children}</span>
    </div>
  );
}

function Roles({ roles }: { roles: readonly ContentRole[] }) {
  const t = useT();
  return (
    <Panel title={t('studio.content.kind.roles')}>
      {roles.map((r) => (
        <Stack key={r.role} gap="var(--space-1)">
          <span style={captionText}>
            {['writer', 'editor', 'owner', 'machines'].includes(r.role)
              ? t(`studio.content.role.${r.role}`)
              : r.role}
            {' · '}
            {t('studio.content.role.gains', { count: r.actions.length })}
          </span>
          <span translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
            {r.actions.join(', ')}
          </span>
        </Stack>
      ))}
    </Panel>
  );
}

export function KindPage({ kind, roles }: { kind: ContentKind; roles: readonly ContentRole[] }) {
  const t = useT();
  return (
    <Stack gap="var(--space-4)">
      <div style={grid('20rem')}>
        <Panel title={t('studio.content.kind.fields', { count: kind.fields.length })} flush>
          <ul style={rows}>
            {kind.fields.map((f) => (
              <Field key={`${f.origin}:${f.name}`} f={f} />
            ))}
          </ul>
        </Panel>
        <Stack gap="var(--space-4)">
          <Panel title={t('studio.content.kind.rules')}>
            <Fact label={t('studio.content.kind.path')}>
              <Mono>{kind.path}</Mono>
            </Fact>
            <Fact label={t('studio.content.kind.listed')}>
              {t(kind.listed ? 'studio.content.kind.listedYes' : 'studio.content.kind.listedNo')}
            </Fact>
            <Fact label={t('studio.content.kind.feed')}>
              {t(kind.feed ? 'studio.content.kind.feedYes' : 'studio.content.kind.feedNo')}
            </Fact>
            <Fact label={t('studio.content.kind.records')}>
              <UsageLine usage={kind.usage} noun="record" />
            </Fact>
          </Panel>
          <Roles roles={roles} />
        </Stack>
      </div>
      <Foot icon="file-text">{t('studio.content.kind.foot')}</Foot>
    </Stack>
  );
}
