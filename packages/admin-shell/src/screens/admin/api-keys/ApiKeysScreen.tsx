// Admin › API keys, read from S5's, S6's and S33's routes: API keys and gateway keys (with this
// month's spend), and MCP clients, each tab only with its feature on (`?tab=`). Making and revoking
// ask first. A new secret lives only in this screen's state: shown once, gone when dismissed, never
// put in the query cache or a log.
import {
  createApiKey,
  createMcpClient,
  GATEWAY_PATH,
  listApiKeys,
  listMcpClients,
  revokeApiKey,
  revokeMcpClient,
} from '@buffcore/contracts/connect';
import { getGatewaySpend } from '@buffcore/contracts/gateway';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAdmin } from '../../../admin-context.ts';
import { useConfirm } from '../../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../../components/states.tsx';
import { useSearchParams } from '../../../router.ts';
import { useOperatorNames } from '../../operators/useOperatorNames.ts';
import { ApiKeysView, keysTabs } from './ApiKeysView.tsx';
import { useKeyConfirms } from './confirms.ts';
import type { KeysTab, NewSecret } from './types.ts';
import { useKeySheet } from './useKeySheet.tsx';

/** The reads this page waits on: loading or a failed one, shown in place of the list. */
function readState(reads: { isPending: boolean; error: unknown; refetch: () => unknown }[]) {
  if (reads.some((r) => r.isPending)) return <Loading />;
  const failed = reads.find((r) => r.error);
  if (failed) return <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />;
  return undefined;
}

export function ApiKeysScreen() {
  const { api, product } = useAdmin();
  const on = (feature: string) => product.features.includes(feature);
  const [search, setSearch] = useSearchParams();
  const operators = useOperatorNames();
  const keys = useRoute(api, listApiKeys, {}, { enabled: on('api-keys') });
  const clients = useRoute(api, listMcpClients, {}, { enabled: on('mcp-server') });
  const spend = useRoute(api, getGatewaySpend, {}, { enabled: on('ai-gateway') });
  const revokeKey = useAction(api, revokeApiKey, [listApiKeys.path]);
  const revokeClient = useAction(api, revokeMcpClient, [listMcpClients.path]);
  const queryClient = useQueryClient();
  const confirm = useConfirm(useDescribeError());
  const words = useKeyConfirms();
  const [created, setCreated] = useState<NewSecret | null>(null);

  const data = {
    keys: on('api-keys') ? (keys.data?.items ?? []) : null,
    clients: on('mcp-server') ? (clients.data?.items ?? []) : null,
    gateway: on('ai-gateway'),
    names: operators.names,
    spend: spend.data?.spend ?? {},
    gatewayUrl: `${api.baseUrl}${GATEWAY_PATH}`,
  };
  const tabs = keysTabs(data);
  const tab = tabs.find((x) => x === search.tab) ?? tabs[0] ?? 'api';

  // The secret goes straight from the answer into this state, and nowhere else.
  const sheet = useKeySheet({
    ask: confirm.ask,
    words,
    create: async (input) => {
      if ('client' in input) {
        const { client, secret } = await api.call(createMcpClient, { body: input.client });
        setCreated({ kind: 'client', name: client.name, clientId: client.id, secret });
        await queryClient.invalidateQueries({ queryKey: ['GET', listMcpClients.path] });
      } else {
        const { key, secret } = await api.call(createApiKey, { body: input.key });
        setCreated({ kind: key.kind, name: key.name, secret, expiresAt: key.expiresAt });
        await queryClient.invalidateQueries({ queryKey: ['GET', listApiKeys.path] });
      }
    },
  });

  const reads = [
    ...(on('api-keys') ? [keys] : []),
    ...(on('mcp-server') ? [clients] : []),
    ...(on('ai-gateway') && tab === 'gateway' ? [spend] : []),
  ];
  const state = operators.pending ? <Loading /> : readState(reads);
  return (
    <ApiKeysView
      {...data}
      tab={tab}
      onTab={(next: KeysTab) => setSearch({ tab: next })}
      onNew={sheet.open}
      onRevokeKey={(key) =>
        confirm.ask({
          ...words.revokeKey(key),
          run: () => revokeKey.mutateAsync({ params: { keyId: key.id } }),
        })
      }
      onRevokeClient={(client) =>
        confirm.ask({
          ...words.revokeClient(client),
          run: () => revokeClient.mutateAsync({ params: { clientId: client.id } }),
        })
      }
      created={created}
      onDismissCreated={() => setCreated(null)}
      notice={confirm.notice}
      overlay={confirm.dialog ?? sheet.element}
      {...(state ? { state } : {})}
    />
  );
}
