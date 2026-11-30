import { fillPath, type RouteDef } from '@buffcore/contracts';
import { validationErrors } from '@buffcore/i18n';
import {
  type Actor,
  AppError,
  type Ctx,
  type FastifyInstance,
  type FoundRoute,
  isAppError,
} from '@buffcore/server';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

/**
 * The MCP server's tools (CONNECT.md): each is a route a module offers, as the caller may reach
 * it, named by its key (`<module>_<name>`). A call is that route's HTTP request, made in-process
 * with the caller's own token, so access, the door rules, the action's rule, idempotency and the
 * audit are the route's own; the answer is the route's answer.
 */

/** Who an MCP request acts for: an operator through the door `mcp`, with their token. */
export interface Caller {
  ctx: Ctx;
  actor: Actor;
  authorization: string;
  language?: string;
}

/** A tool's input: the route's parts, as an agent's action tools take them. */
export interface ToolInput {
  params?: unknown;
  query?: unknown;
  body?: unknown;
}

/** What an action tool adds to its route's description. */
const WAITS =
  'Its rule decides what a call does: it runs, waits for a person to approve it in the inbox (answering { waiting: { itemId, displayId } }), or is refused. With no rule, it waits.';

/** The route's parts as one JSON Schema object, as a client sends them. */
function inputSchema(route: RouteDef): Tool['inputSchema'] {
  const parts = z.object({
    ...(route.params ? { params: route.params } : {}),
    ...(route.query ? { query: route.query.optional() } : {}),
    ...(route.body ? { body: route.body } : {}),
  });
  const { $schema: _, ...schema } = z.toJSONSchema(parts, { io: 'input', unrepresentable: 'any' });
  return schema as Tool['inputSchema'];
}

const tools = new WeakMap<RouteDef, Tool>();

/** A route as a tool: `<module>_<name>`, described as the route is, read-only when it reads. */
export function toolOf({ module, route }: FoundRoute): Tool {
  let tool = tools.get(route);
  if (!tool) {
    const said = route.description ?? `${route.method} ${route.path}`;
    tool = {
      name: `${module}_${route.name}`,
      description: route.action ? `${said} ${WAITS}` : said,
      inputSchema: inputSchema(route),
      annotations: { readOnlyHint: route.method === 'GET' },
    };
    tools.set(route, tool);
  }
  return tool;
}

/**
 * The route's path with the caller's parameters, checked by the route's own schema first: a value
 * the URL would read as another path (`..`) never reaches another route.
 */
function pathOf(route: RouteDef, params: unknown, locale: string): string {
  if (!route.params) return route.path;
  const parsed = route.params.safeParse(params ?? {}, { error: validationErrors(locale) });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: ['params', ...issue.path].join('/'),
      message: issue.message,
    }));
    throw new AppError('validation_failed', { issues });
  }
  const values = parsed.data as Record<string, unknown>;
  if (Object.values(values).some((v) => v === '.' || v === '..')) throw new AppError('bad_request');
  return fillPath(route.path, values);
}

/** A query as the URL carries it: strings, each value once or as a list. */
function queryOf(query: unknown): Record<string, string | string[]> {
  if (typeof query !== 'object' || query === null) return {};
  const pairs = Object.entries(query).filter(([, v]) => v !== undefined && v !== null);
  return Object.fromEntries(
    pairs.map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : String(v)]),
  );
}

/** The route's request as the caller, in-process: their token, language and request ID. */
export function dispatch(
  fastify: FastifyInstance,
  caller: Caller,
  route: RouteDef,
  input: ToolInput,
): Promise<{ statusCode: number; payload: string; json: () => unknown }> {
  const body = route.body && input.body !== undefined ? JSON.stringify(input.body) : undefined;
  return fastify.inject({
    method: route.method,
    url: pathOf(route, input.params, caller.ctx.locale),
    ...(route.query ? { query: queryOf(input.query) } : {}),
    headers: {
      authorization: caller.authorization,
      'x-request-id': caller.ctx.requestId,
      ...(caller.language ? { 'accept-language': caller.language } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { payload: body } : {}),
  });
}

/** A refusal before the route is called, in the route's error shape and the caller's language. */
const refused = (ctx: Ctx, error: AppError) =>
  JSON.stringify({
    code: error.code,
    messageKey: error.messageKey,
    message: ctx.t(error.messageKey),
    ...(error.details ? { details: error.details } : {}),
    requestId: ctx.requestId,
  });

/** Call a tool: the route's answer as text, an error when the route refuses or fails. */
export async function callTool(
  fastify: FastifyInstance,
  caller: Caller,
  route: RouteDef,
  input: ToolInput,
): Promise<CallToolResult> {
  try {
    const res = await dispatch(fastify, caller, route, input);
    const text = res.payload;
    return {
      content: [{ type: 'text', text }],
      ...(res.statusCode >= 400 ? { isError: true } : {}),
    };
  } catch (error) {
    if (!isAppError(error)) throw error;
    return { content: [{ type: 'text', text: refused(caller.ctx, error) }], isError: true };
  }
}
