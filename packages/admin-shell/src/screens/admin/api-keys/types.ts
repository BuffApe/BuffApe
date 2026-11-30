// What Admin › API keys and the OAuth consent page show (v0.6, version P2): the shapes their views
// take. Keys are S5's `ApiKey` rows and MCP clients S6's `McpClient` rows, as their list routes
// return them; the container adds each operator's name and each gateway key's spend this month
// (S33).
import type { ApiKey, ApiKeyKind, McpClient } from '@buffcore/contracts/connect';

export type { ApiKey, ApiKeyKind, McpClient };

/** The tabs: API keys (with `api-keys`), gateway keys (with `ai-gateway`), MCP clients (with `mcp-server`). */
export type KeysTab = 'api' | 'gateway' | 'clients';

/** A secret just made: shown this once, then only its prefix (a key) or that it is set (a client). */
export type NewSecret =
  | { kind: 'api' | 'gateway'; name: string; secret: string; expiresAt: string }
  | { kind: 'client'; name: string; clientId: string; secret: string };

export interface ApiKeysData {
  tab: KeysTab;
  /** Newest first, both kinds; each tab shows its own. Null without `api-keys`: no key tabs. */
  keys: readonly ApiKey[] | null;
  /** Null without `mcp-server`: no MCP clients tab. */
  clients: readonly McpClient[] | null;
  /** Whether `ai-gateway` is on: the gateway keys tab. */
  gateway: boolean;
  /** Operators' names by user ID. Someone missing is no longer an operator; never shown as an ID. */
  names: Readonly<Record<string, string>>;
  /** Each gateway key's spend this month, in millionths of a US dollar, by key ID. */
  spend: Readonly<Record<string, number>>;
  /** The gateway's base URL, for gateway keys (`<api>/v1/gateway`). */
  gatewayUrl: string;
}
