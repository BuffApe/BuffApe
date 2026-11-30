import type { RouteDef } from '@buffcore/contracts';
import {
  listPlaybooks,
  type Playbook,
  type PlaybookRow,
  readPlaybook,
} from '@buffcore/contracts/automation';
import { MCP_PATH } from '@buffcore/contracts/connect';
import {
  AppError,
  type FastifyInstance,
  isAppError,
  type ModuleManifest,
  reachableRoutes,
} from '@buffcore/server';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { toHeaders } from '../identity/index.ts';
import { type Caller, callTool, dispatch, type ToolInput, toolOf } from './mcp-tools.ts';
import { mcpChallenge } from './oauth-door.ts';

/**
 * The app's MCP server (CONNECT.md), at `/mcp` with `mcp-server` on: Streamable HTTP, stateless,
 * for an MCP client signed in with OAuth as an operator (`oauth-door.ts`). Each request gets a
 * server of its own, acting for its caller: the tools are the offered routes their roles reach
 * (`mcp-tools.ts`), and the prompts are the playbooks, read through their routes.
 */

/** The answer to a GET or DELETE: there is no stream to open and no session to end. */
const NOT_ALLOWED = {
  jsonrpc: '2.0',
  error: { code: -32000, message: 'Method not allowed.' },
  id: null,
};

/** A route's answer for the caller; its refusal or failure as an MCP error. */
async function answer(fastify: FastifyInstance, caller: Caller, route: RouteDef, input: ToolInput) {
  const res = await dispatch(fastify, caller, route, input).catch((error: unknown) => {
    if (isAppError(error)) throw new McpError(ErrorCode.InvalidParams, error.code);
    throw error;
  });
  if (res.statusCode === 200) return res.json() as unknown;
  const { message } = res.json() as { message?: string };
  const code = res.statusCode < 500 ? ErrorCode.InvalidParams : ErrorCode.InternalError;
  throw new McpError(code, message ?? `${res.statusCode}`);
}

/** The MCP server for one request, acting for its caller. */
function mcpServer(fastify: FastifyInstance, caller: Caller): Server {
  const { app } = caller.ctx;
  const reachable = reachableRoutes(app, caller.actor);
  const reaches = (route: RouteDef) => reachable.some((found) => found.route === route);
  const server = new Server(
    { name: app.product.name, version: app.env.APE_RELEASE },
    { capabilities: { tools: {}, prompts: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: reachable.map(toolOf) }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    const found = reachable.find((r) => toolOf(r).name === params.name);
    // An unoffered route, or one the caller's roles don't reach, is no tool of theirs.
    if (!found) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    return callTool(fastify, caller, found.route, params.arguments ?? {});
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    if (!reaches(listPlaybooks)) return { prompts: [] };
    const { items } = (await answer(fastify, caller, listPlaybooks, {})) as {
      items: PlaybookRow[];
    };
    return { prompts: items.map(({ area, title }) => ({ name: area, title })) };
  });
  server.setRequestHandler(GetPromptRequestSchema, async ({ params }) => {
    if (!reaches(readPlaybook)) throw new McpError(ErrorCode.InvalidParams, 'Unknown prompt');
    const input = { params: { area: params.name } };
    const playbook = (await answer(fastify, caller, readPlaybook, input)) as Playbook;
    return {
      description: playbook.title,
      messages: [{ role: 'user', content: { type: 'text', text: playbook.body } }],
    };
  });
  return server;
}

/** `/mcp`: only an MCP client's token; anyone else gets the challenge that leads to signing in. */
export const mcpRoutes: NonNullable<ModuleManifest['plugin']> = async (fastify, app) => {
  if (!app.product.features.includes('mcp-server')) return;
  fastify.route({
    method: ['GET', 'POST', 'DELETE'],
    url: MCP_PATH,
    schema: { hide: true },
    async handler(request, reply) {
      const { ctx } = request;
      // A session is a person's, not a machine's, and an API key is not an MCP client's.
      if (ctx.actor?.via !== 'mcp') {
        reply.header('www-authenticate', mcpChallenge(app));
        throw new AppError('unauthenticated');
      }
      if (request.method !== 'POST')
        return reply.status(405).header('allow', 'POST').send(NOT_ALLOWED);
      const language = request.headers['accept-language'];
      const caller: Caller = {
        ctx,
        actor: ctx.actor,
        authorization: String(request.headers.authorization),
        ...(typeof language === 'string' ? { language } : {}),
      };
      const server = mcpServer(fastify, caller);
      const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
      await server.connect(transport);
      try {
        const url = new URL(request.url, app.env.APE_API_URL);
        const headers = toHeaders(request.headers);
        const res = await transport.handleRequest(new Request(url, { method: 'POST', headers }), {
          parsedBody: request.body,
        });
        reply.status(res.status);
        for (const [name, value] of res.headers) reply.header(name, value);
        return reply.send(await res.text());
      } finally {
        await server.close();
      }
    },
  });
};
