/**
 * Set on every studio agent turn (Claude Code, Codex, OpenCode and ACP agents). Under it
 * `ape usage on`, `ape letter`, `ape report send` and the MCP report tools refuse
 * (consent-guard.ts, mcp-report.ts). No imports: the ACP bridge loads it too.
 */
export const AGENT_TURN = 'APE_AGENT_TURN';
