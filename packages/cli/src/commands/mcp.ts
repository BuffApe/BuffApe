import { createI18n } from '@buffcore/i18n';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { developmentOnly, findRoot, loadProject } from '../project.ts';
import { reportApi } from '../report/index.ts';
import { BUFFCORE_RELEASE } from '../version.ts';
import { changeFromError } from './change-from-error.ts';
import { inventoryCue } from './community-cue.ts';
import { inventory, locate } from './inventory.ts';
import { repoRootOf } from './inventory-files.ts';
import { en } from './mcp.en.ts';
import { es } from './mcp.es.ts';
import { apeJson, COMMAND_TOOLS } from './mcp-commands.ts';
import { lazyDatabase } from './mcp-database.ts';
import { searchDocs } from './mcp-docs.ts';
import { reportTools } from './mcp-report.ts';
import { runTests } from './mcp-tests.ts';
import { trackTools } from './mcp-usage.ts';
import { updateNotice, withUpdateNotice } from './update-notice.ts';

const messages = createI18n({ catalogs: [{ en, es }] });

const text = (value: unknown) => ({
  content: [
    {
      type: 'text' as const,
      text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    },
  ],
});

/** Every tool `ape mcp` offers (the skills test checks the tools a skill names against it). */
export const MCP_TOOLS = [
  'app_inventory',
  'db_schema',
  'db_query',
  'recent_errors',
  'change_from_error',
  'run_tests',
  'search_docs',
  'report_draft',
  'report_send',
  ...Object.keys(COMMAND_TOOLS),
];

/**
 * `ape mcp`: the development-only MCP server for coding agents (stdio). It reads the app
 * inventory, the schema, synthetic seed data (read-only), recent errors, tests and docs, and runs
 * the chain's commands (the change, the design system, the prototype, services, deploy).
 * It refuses to start outside development. It opens the database only when a tool needs it,
 * so the inventory and the docs work with no services running.
 */
export async function mcp(): Promise<void> {
  const root = findRoot();
  const { env, composition } = await loadProject(root);
  developmentOnly(env, 'mcp');
  const db = lazyDatabase(env.DATABASE_URL);
  // A newer BuffCore: the inventory carries the line as `updateNotice`, for the agent to pass on.
  const notice = updateNotice(root).catch(() => null);
  const server = new McpServer({
    name: `ape-${composition.product.name}`,
    version: BUFFCORE_RELEASE,
  });
  trackTools(server);
  // The community cue, once per run, only when the app starts.
  const cue = inventoryCue();

  server.registerTool(
    'app_inventory',
    {
      description:
        'The app inventory (`ape manifest --json`): product, features on, modules with their routes, events, AI purposes, tables, jobs, hooks, contributions, kinds, switches, settings, roles, seeds and manifest file; the roles; the app and admin screens with their files; what the start check skipped, and why the app would not start when it would not.',
      annotations: { readOnlyHint: true },
    },
    async () =>
      text(cue(withUpdateNotice(inventory(composition, await locate(root)), await notice))),
  );

  server.registerTool(
    'db_schema',
    {
      description: 'Tables and columns of the development database.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      const rows = await db((em) =>
        em.execute<{ table_name: string; column_name: string; data_type: string }[]>(
          `select table_name, column_name, data_type from information_schema.columns
         where table_schema = 'public' order by table_name, ordinal_position`,
        ),
      );
      if (typeof rows === 'string') return text(rows);
      const tables: Record<string, string[]> = {};
      for (const r of rows) {
        tables[r.table_name] = [...(tables[r.table_name] ?? []), `${r.column_name} ${r.data_type}`];
      }
      return text(tables);
    },
  );

  server.registerTool(
    'db_query',
    {
      description:
        'Run one read-only SQL query on the development database (synthetic seed data only). At most 200 rows.',
      inputSchema: { sql: z.string().describe('A single SELECT or WITH query') },
      annotations: { readOnlyHint: true },
    },
    async ({ sql }) => {
      if (!/^\s*(select|with|explain)\b/i.test(sql) || sql.includes(';'))
        return text('Only one SELECT, WITH or EXPLAIN query.');
      const rows = await db((em) =>
        em.transactional(async (tx) => {
          await tx.execute('set transaction read only');
          return tx.execute(`select * from (${sql}) q limit 200`);
        }),
      );
      return text(rows);
    },
  );

  server.registerTool(
    'recent_errors',
    {
      description: 'Recent error groups (scrubbed) with their latest stack.',
      inputSchema: { limit: z.number().int().min(1).max(50).default(10) },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) =>
      text(
        await db((em) =>
          em.execute(
            `select g.id, g.title, g.source, g.where, g.status, g.count, g.last_seen_at,
             (select stack from error_events e where e.group_id = g.id order by at desc limit 1) as stack
           from error_groups g order by g.last_seen_at desc limit ?`,
            [limit],
          ),
        ),
      ),
  );

  server.registerTool(
    'change_from_error',
    {
      description:
        "Write a fix change file in plan/changes from an error group (its id, from recent_errors): what failed, where, how often, since when; scrubbed, no person beyond an ID. Returns the change's id and file, or the one already written for that group.",
      inputSchema: { group: z.string().describe("The error group's id") },
    },
    async ({ group }) => text(await db((em) => changeFromError(root, em, group))),
  );

  server.registerTool(
    'run_tests',
    {
      description:
        "Run one package's tests (its `test` script, with coverage floors) and return pass or fail with the counts and failing files.",
      inputSchema: {
        package: z.string().describe('The package name, e.g. @buffcore/server or playground'),
      },
    },
    async ({ package: pkg }) => text(runTests(pkg, repoRootOf(root))),
  );

  server.registerTool(
    'search_docs',
    {
      description: messages.t(
        new Intl.NumberFormat().resolvedOptions().locale,
        'mcp.docs.description',
      ),
      inputSchema: { query: z.string().min(2) },
      annotations: { readOnlyHint: true },
    },
    async ({ query }) => text(await searchDocs(root, query)),
  );

  reportTools(server, root, reportApi);

  for (const [name, tool] of Object.entries(COMMAND_TOOLS)) {
    server.registerTool(
      name,
      {
        description: tool.description,
        inputSchema: tool.input,
        annotations: { readOnlyHint: tool.readOnly, destructiveHint: Boolean(tool.destructive) },
        ...(name === 'change_check'
          ? { _meta: { 'anthropic/requiresUserInteraction': true } }
          : {}),
      },
      async (input: Record<string, unknown>) => text(await apeJson(tool.args(input), root)),
    );
  }

  await server.connect(new StdioServerTransport());
}
