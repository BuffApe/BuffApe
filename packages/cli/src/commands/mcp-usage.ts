import { MCP_TOOLS } from '@buffcore/analytics';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { track } from '../usage.ts';

type Handler = (...args: unknown[]) => unknown;

/**
 * Every tool registered after this records `mcp_tool_used { tool, ok }` as `agent` (C7): only the
 * tool's name and whether it worked, never what the agent asked or got back. A tool the event
 * list doesn't hold sends nothing.
 */
export function trackTools(server: McpServer): void {
  const register = server.registerTool.bind(server) as (...args: unknown[]) => unknown;
  const used = (tool: string, ok: boolean) => {
    if ((MCP_TOOLS as readonly string[]).includes(tool))
      track('mcp_tool_used', { tool: tool as (typeof MCP_TOOLS)[number], ok, surface: 'agent' });
  };
  (server as { registerTool: unknown }).registerTool = (
    name: string,
    config: unknown,
    handler: Handler,
  ) =>
    register(name, config, async (...args: unknown[]) => {
      try {
        const result = await handler(...args);
        used(name, !(result as { isError?: boolean } | undefined)?.isError);
        return result;
      } catch (error) {
        used(name, false);
        throw error;
      }
    });
}
