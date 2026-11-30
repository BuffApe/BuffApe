// Admin › API keys: keys for scripts (a subset of their operator's roles), gateway keys for the AI
// gateway (with `ai-gateway`, each with this month's spend) and the MCP clients an Owner registers
// (with `mcp-server`). Each secret is shown once; making or revoking anything asks first. A view:
// props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { captionText } from '../../../components/styles.ts';
import { Tabs } from '../../../components/Tabs.tsx';
import { ApiKeyList, ClientList, GatewayKeyList } from './KeyLists.tsx';
import { SecretOnce } from './SecretOnce.tsx';
import type { ApiKey, ApiKeysData, KeysTab, McpClient, NewSecret } from './types.ts';

export interface ApiKeysViewProps extends ApiKeysData {
  onTab: (tab: KeysTab) => void;
  /** Open the sheet that makes a key of this tab's kind, or registers a client. */
  onNew: (tab: KeysTab) => void;
  onRevokeKey: (key: ApiKey) => void;
  onRevokeClient: (client: McpClient) => void;
  /** The secret just made: shown this once. */
  created?: NewSecret | null;
  onDismissCreated: () => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** A sheet, or the question asked before a change. */
  overlay?: ReactNode;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

/** The tabs the features on give: keys with `api-keys`, gateway keys too with `ai-gateway`. */
export function keysTabs(data: Pick<ApiKeysData, 'keys' | 'clients' | 'gateway'>): KeysTab[] {
  return [
    ...(data.keys ? (['api'] as const) : []),
    ...(data.keys && data.gateway ? (['gateway'] as const) : []),
    ...(data.clients ? (['clients'] as const) : []),
  ];
}

export function ApiKeysView({
  onTab,
  onNew,
  onRevokeKey,
  onRevokeClient,
  created,
  onDismissCreated,
  notice,
  state,
  overlay,
  ...data
}: ApiKeysViewProps) {
  const t = useT();
  const tabs = keysTabs(data).map((tab): [KeysTab, string] => [
    tab,
    t(`admin.connect.tabs.${tab}`),
  ]);
  const keys = (data.keys ?? []).filter(
    (k) => k.kind === (data.tab === 'gateway' ? 'gateway' : 'api'),
  );
  const list =
    data.tab === 'clients' && data.clients ? (
      <ClientList clients={data.clients} names={data.names} onRevoke={onRevokeClient} />
    ) : data.tab === 'gateway' ? (
      <GatewayKeyList keys={keys} data={data} onRevoke={onRevokeKey} />
    ) : (
      <ApiKeyList keys={keys} data={data} onRevoke={onRevokeKey} />
    );
  return (
    <Page
      audit={false}
      title={t('admin.rail.apiKeys')}
      sub={t('admin.connect.sub')}
      actions={
        <Button icon="plus" onClick={() => onNew(data.tab)}>
          {t(`admin.connect.new.${data.tab}`)}
        </Button>
      }
    >
      {notice}
      {created && (
        <SecretOnce created={created} gatewayUrl={data.gatewayUrl} onDone={onDismissCreated} />
      )}
      {tabs.length > 1 && (
        <Tabs label={t('admin.rail.apiKeys')} tabs={tabs} value={data.tab} onChange={onTab} />
      )}
      <span style={caption}>{t(`admin.connect.about.${data.tab}`)}</span>
      {state ?? list}
      {overlay}
    </Page>
  );
}
