// Made-up keys and MCP clients for the v0.6 Admin › API keys scenes (version P2) and the consent
// page. Every key, secret and person here is invented; the secrets are not real keys.
import type * as admin from '../../admin/src/prototype/views.ts';
import { ANA, LUIS, NOW } from './operations.ts';

const id = (n: number) => `01928c6e-5000-7000-8000-${String(n).padStart(12, '0')}`;

/** An operator who left: their key shows "No longer an operator", never their ID. */
const FORMER = id(99);

export const names = { [ANA]: 'Ana Rivera', [LUIS]: 'Luis Ortega' };

const key = (n: number, over: Partial<admin.ApiKey>): admin.ApiKey => ({
  id: id(n),
  kind: 'api',
  name: 'Nightly export',
  prefix: 'sk_api_7Fq2',
  operatorId: ANA,
  roles: ['owner'],
  status: 'active',
  createdAt: '2026-10-01T09:00:00.000Z',
  expiresAt: '2026-12-30T09:00:00.000Z',
  lastUsedAt: '2026-10-13T02:00:00.000Z',
  revokedAt: null,
  ...over,
});

export const keys: admin.ApiKey[] = [
  key(1, { name: 'Nightly export', roles: ['support'] }),
  key(2, {
    name: 'Content checks',
    prefix: 'sk_api_k9Wd',
    operatorId: LUIS,
    roles: ['content'],
    status: 'inactive',
    createdAt: '2026-09-20T11:00:00.000Z',
    expiresAt: '2026-12-19T11:00:00.000Z',
    lastUsedAt: '2026-10-08T18:31:00.000Z',
  }),
  key(3, {
    name: 'Old backup script',
    prefix: 'sk_api_P0aa',
    operatorId: FORMER,
    roles: ['support'],
    status: 'revoked',
    createdAt: '2026-07-01T09:00:00.000Z',
    expiresAt: '2026-09-29T09:00:00.000Z',
    lastUsedAt: '2026-08-02T03:00:00.000Z',
    revokedAt: '2026-08-02T10:15:00.000Z',
  }),
  key(4, {
    name: 'Trial import',
    prefix: 'sk_api_Zt31',
    roles: ['support', 'content'],
    status: 'expired',
    createdAt: '2026-08-01T09:00:00.000Z',
    expiresAt: '2026-08-31T09:00:00.000Z',
    lastUsedAt: null,
  }),
  key(10, {
    kind: 'gateway',
    name: 'Homework helper app',
    prefix: 'sk_gw_c4Lm',
    roles: [],
    createdAt: '2026-10-05T12:00:00.000Z',
    expiresAt: '2027-01-03T12:00:00.000Z',
    lastUsedAt: '2026-10-13T14:12:00.000Z',
  }),
  key(11, {
    kind: 'gateway',
    name: 'Evaluation scripts',
    prefix: 'sk_gw_Ue8r',
    roles: [],
    createdAt: '2026-09-02T12:00:00.000Z',
    expiresAt: '2026-10-02T12:00:00.000Z',
    status: 'expired',
    lastUsedAt: '2026-10-01T20:44:00.000Z',
  }),
];

/** This month's spend per gateway key, in millionths of a dollar. */
export const spend = { [id(10)]: 3_418_200, [id(11)]: 912_000 };

export const clients: admin.McpClient[] = [
  {
    id: id(20),
    name: 'Claude',
    audience: 'operators',
    redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
    createdBy: ANA,
    createdAt: '2026-10-10T16:00:00.000Z',
    grants: 1,
    revokedAt: null,
  },
  {
    id: id(21),
    name: 'MCP Inspector',
    audience: 'operators',
    redirectUris: ['http://localhost:6274/oauth/callback'],
    createdBy: LUIS,
    createdAt: '2026-10-08T10:30:00.000Z',
    grants: 0,
    revokedAt: '2026-10-09T09:00:00.000Z',
  },
];

export const gatewayUrl = 'http://p2.localhost:4387/v1/gateway';

/** Admin › API keys with every feature on, on its first tab. */
export const keysPage = {
  tab: 'api' as const,
  keys,
  clients,
  gateway: true,
  names,
  spend,
  gatewayUrl,
};

export const newKey = { name: 'Weekly report', roles: ['support'], days: '90' as const };
export const newGatewayKey = { name: 'Reading app', roles: [], days: '90' as const };
export const newClient = {
  name: 'Claude Code',
  redirects: 'http://localhost:33418/callback\nhttp://127.0.0.1:33418/callback',
};

/** The Owner's roles, for a new API key. */
export const ownerRoles = ['owner', 'support', 'content'];

export const createdKey: admin.NewSecret = {
  kind: 'api',
  name: 'Weekly report',
  secret: 'sk_api_W3ek1yR3p0rtXmpl7v8b2Lq9ZtN4cH6yD1sF0aJ',
  expiresAt: '2027-01-11T14:30:00.000Z',
};
export const createdGatewayKey: admin.NewSecret = {
  kind: 'gateway',
  name: 'Reading app',
  secret: 'sk_gw_R3ad1ngAppXmpl5k2Pq8Wz7Lm3Nb6Vc4Hd9Jf1',
  expiresAt: '2027-01-11T14:30:00.000Z',
};
export const createdClient: admin.NewSecret = {
  kind: 'client',
  name: 'Claude Code',
  clientId: '01928c6e-5000-7000-8000-000000000022',
  secret: 'sk_ocs_Cl4ud3C0d3Xmpl8r2Tq6Wn1Ly5Kp9Vd3Gh7Jb0',
};

export const consent = {
  product: 'Playground',
  env: 'development' as const,
  client: { name: 'Claude', redirectHost: 'claude.ai' },
  person: { name: 'Ana Rivera', email: 'ana.rivera@example.test', roles: ['owner'] },
};

export { NOW };
