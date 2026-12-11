import type { StdioOptions } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The fixed word the launcher (`process.ts` `agentStart`) runs as the ACP bridge. */
export const ACP_BRIDGE = 'ape-acp-bridge';

const suffix = () => (import.meta.url.endsWith('.ts') ? 'ts' : 'js');

/**
 * The bridge script beside this file, as `turn-guard.ts` finds `permission-tool`: in the published
 * CLI, `dist/commands/ui/chat/acp/bridge.js`, whose `@agentclientprotocol/sdk` import resolves
 * from the CLI's own dependencies.
 */
export function acpBridge(): string {
  return fileURLToPath(new URL(`./acp/bridge.${suffix()}`, import.meta.url));
}

/** Node's arguments for one bridge run: on Windows the stop relay first (`acp-stop-relay.ts`). */
export function acpBridgeArgs(spec: string, platform = process.platform): string[] {
  const relay = new URL(`./acp-stop-relay.${suffix()}`, import.meta.url).href;
  return [...(platform === 'win32' ? ['--import', relay] : []), acpBridge(), spec];
}

/** The bridge's pipes; on Windows an IPC channel too, for the stop relay. */
export const acpBridgeStdio = (platform = process.platform): StdioOptions =>
  platform === 'win32' ? ['pipe', 'pipe', 'pipe', 'ipc'] : ['pipe', 'pipe', 'pipe'];
