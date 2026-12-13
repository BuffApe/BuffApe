// `ape mcp`'s two report tools: `ape report draft` and `ape report send` for an agent, through the
// same two functions (`report/types.ts`), never a second path.
import { reportInput } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ReportApi } from '../report/types.ts';
import { AGENT_TURN } from './agent-turn.ts';
import { en } from './mcp.en.ts';
import { es } from './mcp.es.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const t = (key: 'mcp.report.refused' | 'mcp.report.agentTurn') =>
  messages.t(new Intl.NumberFormat().resolvedOptions().locale, key);

const answer = (value: unknown, isError = false) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
  ...(isError ? { isError: true } : {}),
});

/**
 * `report_draft` builds, cleans and saves a draft (nothing leaves the computer) and returns it in
 * full, for the agent to show the person. `report_send` sends only a draft `report_draft` saved in
 * this `ape mcp` run, once: any other id is refused before anything is sent. Asking the person
 * between the two is the agent's (the `ape-community` skill), and the agent's own prompt asks too.
 */
export function reportTools(
  server: McpServer,
  root: string,
  api: ReportApi,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const drafted = new Set<string>();
  // In a studio agent's turn the person reports from the studio's sheet, never the agent.
  const turn = () =>
    env[AGENT_TURN] === '1'
      ? answer({ state: 'refused', why: t('mcp.report.agentTurn') }, true)
      : null;

  server.registerTool(
    'report_draft',
    {
      description:
        "Draft a problem report about BuffCore itself (not the product's code), as `ape report draft` does: cleaned, saved in .ape/reports/, nothing sent. Show the person the whole draft, then send it with report_send only on their yes.",
      inputSchema: {
        kind: reportInput.shape.kind,
        what: z.string().min(1).describe('What happened, in the words the person agreed to'),
        expected: z.string().optional().describe('What they expected instead'),
        email: z.string().optional().describe('For a reply, only if the person gave it'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (input) => {
      const refused = turn();
      if (refused) return refused;
      const draft = await api.draftReport(reportInput.parse(input), root);
      drafted.add(draft.id);
      return answer(draft);
    },
  );

  server.registerTool(
    'report_send',
    {
      description:
        'Send a draft report_draft saved in this session, as `ape report send` does, after the person saw it in full and said yes. Any other id is refused.',
      inputSchema: { id: z.string().describe("The draft's id, from report_draft") },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      _meta: { 'anthropic/requiresUserInteraction': true },
    },
    async ({ id }) => {
      const refused = turn();
      if (refused) return refused;
      if (!drafted.has(id)) return answer({ state: 'refused', why: t('mcp.report.refused') }, true);
      const result = await api.sendReport(id, root);
      // Sent: never again. Waiting (offline): the saved draft may go later, through this same tool.
      if (result.state === 'sent') drafted.delete(id);
      return answer(result);
    },
  );
}
