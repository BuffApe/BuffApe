// The lists on Admin › API keys: API keys (with their roles), gateway keys (with this month's
// spend) and MCP clients. Each shows whose it is by name, whether it works now, and Revoke.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { DataList } from '../../../components/DataList.tsx';
import { captionText, monoText } from '../../../components/styles.ts';
import { useFormat, useRoleLabel } from '../../../hooks.ts';
import type { ApiKey, ApiKeysData, McpClient } from './types.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;
const mono = { ...monoText, color: 'var(--text-muted)' } as const;

/** An operator by name; one no longer in the list is said so, never shown by ID. */
export function useOperatorName(names: ApiKeysData['names']) {
  const t = useT();
  return (id: string) => names[id] ?? t('admin.connect.formerOperator');
}

export function KeyStatusBadge({ status }: { status: ApiKey['status'] }) {
  const t = useT();
  const label = t(`admin.connect.status.${status}`);
  if (status === 'active') return <Badge status="healthy">{label}</Badge>;
  if (status === 'inactive') {
    return (
      <Badge tone="attention" icon="triangle-alert">
        {label}
      </Badge>
    );
  }
  return <Badge icon={status === 'expired' ? 'clock' : 'power'}>{label}</Badge>;
}

/** Whether it works now; a stopped key says why. */
function KeyStatus({ k }: { k: ApiKey }) {
  const t = useT();
  return (
    <span style={{ ...stack, gap: 'var(--space-1)', alignItems: 'flex-start' }}>
      <KeyStatusBadge status={k.status} />
      {k.status === 'inactive' && (
        <span style={caption}>{t(`admin.connect.inactiveWhy.${k.kind}`)}</span>
      )}
    </span>
  );
}

function NameCell({ name, code }: { name: string; code: string }) {
  return (
    <span style={stack}>
      <span style={{ color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>{name}</span>
      <span translate="no" style={{ ...mono, overflowWrap: 'anywhere' }}>
        {code}
      </span>
    </span>
  );
}

function RevokeButton({ name, onRevoke }: { name: string; onRevoke: () => void }) {
  const t = useT();
  return (
    <Button
      size="sm"
      variant="secondary"
      icon="power"
      aria-label={t('admin.connect.revokeNamed', { name })}
      onClick={onRevoke}
    >
      {t('admin.connect.revoke')}
    </Button>
  );
}

const usable = (k: ApiKey) => k.status === 'active' || k.status === 'inactive';

interface KeyListProps {
  keys: readonly ApiKey[];
  data: Pick<ApiKeysData, 'names' | 'spend'>;
  onRevoke: (key: ApiKey) => void;
}

/** When it stops, and when it was last used. */
function Dates({ k }: { k: ApiKey }) {
  const t = useT();
  const f = useFormat();
  const ends = k.revokedAt
    ? t('admin.connect.revokedAt', { date: f.dateTime(k.revokedAt) })
    : t(k.status === 'expired' ? 'admin.connect.expiredAt' : 'admin.connect.expiresAt', {
        date: f.dateTime(k.expiresAt),
      });
  return (
    <span style={stack}>
      <span style={caption}>{ends}</span>
      <span style={caption}>
        {k.lastUsedAt
          ? t('admin.connect.lastUsed', { date: f.dateTime(k.lastUsedAt) })
          : t('admin.connect.neverUsed')}
      </span>
    </span>
  );
}

export function ApiKeyList({ keys, data, onRevoke }: KeyListProps) {
  const t = useT();
  const f = useFormat();
  const role = useRoleLabel();
  const operator = useOperatorName(data.names);
  return (
    <DataList
      label={t('admin.connect.tabs.api')}
      cols={[
        { k: t('admin.connect.cols.key'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.connect.cols.belongs'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.connect.cols.status'), w: 'minmax(0,1fr)' },
        { k: t('admin.connect.cols.dates'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.connect.cols.revoke'), w: 'minmax(0,0.9fr)', end: true },
      ]}
      rows={keys.map((k) => ({
        id: k.id,
        cells: [
          { v: k.name, el: <NameCell name={k.name} code={`${k.prefix}…`} /> },
          {
            v: operator(k.operatorId),
            el: (
              <span style={stack}>
                <span>{operator(k.operatorId)}</span>
                <span style={caption}>{f.list(k.roles.map(role))}</span>
              </span>
            ),
          },
          { v: k.status, el: <KeyStatus k={k} /> },
          { v: k.createdAt, el: <Dates k={k} /> },
          usable(k) ? { el: <RevokeButton name={k.name} onRevoke={() => onRevoke(k)} /> } : null,
        ],
      }))}
      empty={t('admin.connect.empty.api')}
    />
  );
}

export function GatewayKeyList({ keys, data, onRevoke }: KeyListProps) {
  const t = useT();
  const f = useFormat();
  const operator = useOperatorName(data.names);
  return (
    <DataList
      label={t('admin.connect.tabs.gateway')}
      cols={[
        { k: t('admin.connect.cols.key'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.connect.cols.belongs'), w: 'minmax(0,1.2fr)' },
        { k: t('admin.connect.cols.status'), w: 'minmax(0,1fr)' },
        { k: t('admin.connect.cols.spend'), w: 'minmax(0,1fr)', end: true },
        { k: t('admin.connect.cols.dates'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.connect.cols.revoke'), w: 'minmax(0,0.9fr)', end: true },
      ]}
      rows={keys.map((k) => {
        const spend = data.spend[k.id] ?? 0;
        return {
          id: k.id,
          cells: [
            { v: k.name, el: <NameCell name={k.name} code={`${k.prefix}…`} /> },
            { v: operator(k.operatorId) },
            { v: k.status, el: <KeyStatus k={k} /> },
            { v: spend, el: f.spend(spend) },
            { v: k.createdAt, el: <Dates k={k} /> },
            usable(k) ? { el: <RevokeButton name={k.name} onRevoke={() => onRevoke(k)} /> } : null,
          ],
        };
      })}
      empty={t('admin.connect.empty.gateway')}
    />
  );
}

export function ClientList({
  clients,
  names,
  onRevoke,
}: {
  clients: readonly McpClient[];
  names: ApiKeysData['names'];
  onRevoke: (client: McpClient) => void;
}) {
  const t = useT();
  const f = useFormat();
  const operator = useOperatorName(names);
  const host = (uri: string) => {
    try {
      return new URL(uri).host;
    } catch {
      return uri;
    }
  };
  return (
    <DataList
      label={t('admin.connect.tabs.clients')}
      cols={[
        { k: t('admin.connect.cols.client'), w: 'minmax(0,1.6fr)' },
        { k: t('admin.connect.cols.returns'), w: 'minmax(0,1.3fr)' },
        { k: t('admin.connect.cols.registered'), w: 'minmax(0,1.4fr)' },
        { k: t('admin.connect.cols.status'), w: 'minmax(0,1.4fr)' },
        { k: t('admin.connect.cols.revoke'), w: 'minmax(0,0.9fr)', end: true },
      ]}
      rows={clients.map((c) => ({
        id: c.id,
        cells: [
          { v: c.name, el: <NameCell name={c.name} code={c.id} /> },
          {
            el: (
              <span translate="no" style={{ ...mono, overflowWrap: 'anywhere' }}>
                {f.list([...new Set(c.redirectUris.map(host))])}
              </span>
            ),
          },
          {
            v: c.createdAt,
            el: (
              <span style={stack}>
                <span>{operator(c.createdBy)}</span>
                <span style={caption}>{f.dateTime(c.createdAt)}</span>
              </span>
            ),
          },
          {
            el: (
              <span style={{ ...stack, gap: 'var(--space-1)', alignItems: 'flex-start' }}>
                <KeyStatusBadge status={c.revokedAt ? 'revoked' : 'active'} />
                <span style={caption}>
                  {c.revokedAt
                    ? t('admin.connect.revokedAt', { date: f.dateTime(c.revokedAt) })
                    : t('admin.connect.grants', { count: c.grants })}
                </span>
              </span>
            ),
          },
          c.revokedAt
            ? null
            : {
                el: <RevokeButton name={c.name} onRevoke={() => onRevoke(c)} />,
              },
        ],
      }))}
      empty={t('admin.connect.empty.clients')}
    />
  );
}
