// BuffCore's v0.6 access (version P2, "Operations, automation and access") as scenes and flows,
// with the made-up data in `data/access.ts`: Admin › API keys (keys, gateway keys with this month's
// spend, MCP clients, a secret shown once) and the OAuth consent page. Added to the prototype in
// `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  clients,
  consent,
  createdClient,
  createdGatewayKey,
  createdKey,
  keys,
  keysPage,
  newClient,
  newGatewayKey,
  newKey,
  ownerRoles,
} from './data/access.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const revokeKey = (keys[0] as admin.ApiKey).id;
const revokeClient = (clients[0] as admin.McpClient).id;

export const accessScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'api-keys',
    title: 'Admin › API keys · working, stopped, revoked (by a former operator) and expired',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: keysPage,
  },
  {
    key: 'api-key-new',
    title: 'Admin › API keys · a new key, with roles the Owner holds',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, sheet: { kind: 'api', draft: newKey }, roles: ownerRoles },
  },
  {
    key: 'api-key-creating',
    title: 'Admin › API keys · making it asks first',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, sheet: { kind: 'api', draft: newKey }, asking: 'create' },
  },
  {
    key: 'api-key-created',
    title: 'Admin › API keys · the key, shown once',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, created: createdKey },
  },
  {
    key: 'api-key-revoking',
    title: 'Admin › API keys · revoking asks first',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, asking: { revoke: revokeKey } },
  },
  {
    key: 'gateway-keys',
    title: 'Admin › API keys › Gateway keys · with this month’s spend',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, tab: 'gateway' },
  },
  {
    key: 'gateway-key-created',
    title: 'Admin › API keys › Gateway keys · a new key, shown once, with the base URL',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, tab: 'gateway', created: createdGatewayKey },
  },
  {
    key: 'gateway-key-new',
    title: 'Admin › API keys › Gateway keys · a new key: a name and how long',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, tab: 'gateway', sheet: { kind: 'gateway', draft: newGatewayKey } },
  },
  {
    key: 'mcp-clients',
    title: 'Admin › API keys › MCP clients · registered, one revoked',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, tab: 'clients' },
  },
  {
    key: 'mcp-client-register',
    title: 'Admin › API keys › MCP clients · registering a client',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, tab: 'clients', sheet: { kind: 'clients', draft: newClient } },
  },
  {
    key: 'mcp-client-register-members',
    title: 'Admin › API keys › MCP clients · registering one for members (the user door on)',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: {
      ...keysPage,
      tab: 'clients',
      sheet: { kind: 'clients', draft: { ...newClient, audience: 'members' } },
      audiences: true,
    },
  },
  {
    key: 'mcp-client-created',
    title: 'Admin › API keys › MCP clients · its client ID, and the secret shown once',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, tab: 'clients', created: createdClient },
  },
  {
    key: 'mcp-client-revoking',
    title: 'Admin › API keys › MCP clients · revoking asks first, and says who loses it',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, tab: 'clients', asking: { revoke: revokeClient } },
  },
  {
    key: 'api-keys-only',
    title: 'Admin › API keys · without the gateway or MCP: no tabs',
    surface: 'admin',
    view: 'ApiKeysScene',
    props: { ...keysPage, gateway: false, clients: null },
  },
  {
    key: 'oauth-consent',
    title: 'OAuth consent · Claude asks to act as the Owner',
    surface: 'admin',
    view: 'OAuthConsentView',
    props: { ...consent, onAllow: tap, onDeny: tap, onSignOut: tap, onConsole: tap },
  },
  {
    key: 'oauth-consent-broken',
    title: 'OAuth consent · a link that names no registered client',
    surface: 'admin',
    view: 'OAuthConsentView',
    props: { ...consent, client: null, onAllow: tap, onDeny: tap, onSignOut: tap, onConsole: tap },
  },
];

export const accessFlows: Flow[] = [
  {
    key: 'api-key',
    title: 'An API key, made and shown once',
    steps: [
      {
        scene: 'api-key-new',
        caption: 'A name, only roles the Owner holds, and how long it lasts.',
      },
      {
        scene: 'api-key-creating',
        caption: 'Making it asks first: what it can do, and that it shows once.',
      },
      {
        scene: 'api-key-created',
        caption: 'The key, this once. After that only its first characters.',
      },
    ],
  },
  {
    key: 'connect-claude',
    title: 'Connect Claude over MCP',
    steps: [
      {
        scene: 'mcp-client-register',
        caption: 'The Owner registers the client and where it returns.',
      },
      { scene: 'mcp-client-created', caption: 'Its client ID, and the secret shown once.' },
      { scene: 'oauth-consent', caption: 'Signed in with the authenticator, the Owner allows it.' },
    ],
  },
];
