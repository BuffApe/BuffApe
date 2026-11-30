import { defineModule, type ModuleManifest } from '@buffcore/server';
import { actsFor, authPlugins } from '../identity/index.ts';
import { onDeleteAccount } from '../privacy/index.ts';
import { requesterLive } from '../rules/index.ts';
import { keyRoutes } from './api-keys.ts';
import { webhookJob } from './deliver-webhook.ts';
import { discoveryRoutes } from './discovery.ts';
import { ApiKey, MachineKeyEntity, MemberKeyEntity } from './entities.ts';
import { authenticateKey, keyIsLive, keyOperator } from './key-auth.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { lookupRoutes } from './lookup.ts';
import { forgetMachineKeys, machineKind, revokeMovedPartKeys } from './machine-keys.ts';
import { mcpRoutes } from './mcp.ts';
import { forgetMemberDoor } from './member-clients.ts';
import { memberRoutes, ownAskKind } from './member-routes.ts';
import migrations from './migrations/index.ts';
import { mcpOAuth } from './oauth.ts';
import { clientRoutes } from './oauth-clients.ts';
import { authenticateMcp } from './oauth-door.ts';
import { oauthEntities } from './oauth-entities.ts';
import { oauthRoutes } from './oauth-metadata.ts';
import { WebhookDelivery } from './webhook-entity.ts';
import { retainWebhookDeliveries } from './webhook-retention.ts';

/** A deleted account's grants and member keys go with it, and its machine keys with them on. */
const forgetAccount = (machineKeys: boolean) =>
  onDeleteAccount.add(async (ctx, { accountId }) => {
    await forgetMemberDoor(ctx, accountId);
    if (machineKeys) await forgetMachineKeys(ctx, accountId);
    return {};
  });

export interface ConnectOptions {
  /** The `machine-keys` feature: an account's machine keys and the `machine` actor kind. */
  machineKeys?: boolean;
}

/**
 * Machine doors (CONNECT.md), composed when `api-keys`, `mcp-server` or `machine-keys` is on: API
 * keys and gateway keys, OAuth clients for MCP clients, and the app's MCP server. What may leave
 * through them is the product's `connect.allowOut` in `buffcore.config.ts`. With `machineKeys`,
 * an account's machine keys too, signing in as the `machine` actor kind; without it, connect adds
 * no kind, so a product may add its own `machine`.
 */
export function connectModule({ machineKeys = false }: ConnectOptions = {}): ModuleManifest {
  return defineModule({
    key: 'connect',
    description:
      "Machine doors: operators' API and gateway keys, OAuth 2.1 clients, MCP tools and display-ID lookup. With machine-keys on, accounts' part-machine keys and product-held or account-held intake keys scoped to one extension's marked routes; only console Owners manage intake keys. Extensions queue signed webhooks through their allowed hosts, with retries and delivery metadata retained for 30 days. Offered routes keep sensitive kinds inside unless the product allows them out. With user-door on, members' own AI clients and API keys act in one account, with held calls answered by that member in the app.",
    entities: [ApiKey, MachineKeyEntity, MemberKeyEntity, WebhookDelivery, ...oauthEntities],
    jobs: [webhookJob],
    migrations,
    routes: [...keyRoutes, ...lookupRoutes, ...discoveryRoutes, ...clientRoutes, ...memberRoutes],
    plugin: async (fastify, app) => {
      await oauthRoutes(fastify, app);
      await mcpRoutes(fastify, app);
    },
    hooks: {
      // An MCP client's access token first, then a key.
      'server.authenticate': async (request, app, reply) =>
        (await authenticateMcp(request, app, reply)) ??
        authenticateKey(request, app, { machineKeys }),
    },
    // OAuth 2.1 for MCP clients, as plugins of identity's sign-in library (`mcp-server` on), and
    // the operator an API key acts for, whose rights in an account are the key's, and whether a
    // key that asked for a held call (a machine's too, with machine keys) still works when a
    // person approves it. With machine keys, the `machine` kind they sign in as (read by rules
    // as a machine), and an account's keys going when it is deleted.
    contributes: [
      authPlugins.add({ mcp: mcpOAuth }),
      actsFor.add(keyOperator),
      requesterLive.add((ctx, actor) => keyIsLive(ctx, actor, { machineKeys })),
      // The user door: a member's held call is theirs to answer. A deleted account's grants and
      // keys go with it.
      ownAskKind,
      forgetAccount(machineKeys),
      revokeMovedPartKeys,
      retainWebhookDeliveries,
      ...(machineKeys ? [machineKind] : []),
    ],
    catalog: { en, es },
  });
}

export default connectModule();
