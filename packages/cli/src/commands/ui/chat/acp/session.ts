/**
 * The start of an ACP turn: `initialize`, the sign-in status when the agent offers it, then the
 * session: `session/resume` when offered, else `session/load` (its replay is dropped by the
 * turn), else a new one that carries the chat's history. ACP's "authentication required" ends the
 * turn as signed out at once, except one `authenticate` with the studio's chosen method. A session
 * id the studio couldn't resume (its `safeSession` rule) fails the turn as `protocol`.
 * Plain Node only.
 */
import { readFileSync } from 'node:fs';
import {
  type ClientContext,
  type InitializeResponse,
  type McpServer,
  methods,
  type NewSessionResponse,
  PROTOCOL_VERSION,
  type SessionConfigOption,
  type SessionModeState,
} from '@agentclientprotocol/sdk';
import { AGENT_TURN } from '../../../agent-turn.ts';
import type { AcpCode } from './lines.ts';
import type { AcpSpec } from './spec.ts';

/** ACP's "authentication required" error. */
export const AUTH_REQUIRED = -32000;

/** A turn that ends with one of the bridge's codes. */
export class TurnFailure extends Error {
  readonly code: AcpCode;
  constructor(code: AcpCode) {
    super(code);
    this.code = code;
  }
}

/** Waits for one request, as long as the turn goes on (see `turn.ts`). */
export type Step = <T>(request: Promise<T>) => Promise<T>;

function cliVersion(): string {
  try {
    const url = new URL('../../../../../package.json', import.meta.url);
    const version = (JSON.parse(readFileSync(url, 'utf8')) as { version?: unknown }).version;
    return typeof version === 'string' ? version : '0';
  } catch {
    return '0';
  }
}

/** `initialize`: no file system or terminal offered; an agent below the minimum is too old. */
export async function initialize(
  agent: ClientContext,
  spec: AcpSpec,
  step: Step,
): Promise<InitializeResponse> {
  const init = await step(
    agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: { name: 'ape', version: cliVersion() },
    }),
  );
  if (typeof init.protocolVersion !== 'number' || init.protocolVersion < spec.minimumProtocol)
    throw new TurnFailure('old');
  return init;
}

export const authRequired = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === AUTH_REQUIRED;

/** The `ape` MCP server, as a stdio server, when the studio passed one. */
const mcpServers = (spec: AcpSpec): McpServer[] =>
  spec.mcp
    ? [
        {
          name: spec.mcp.name,
          command: spec.mcp.command,
          args: spec.mcp.args,
          // The studio's agent-turn marker, so the report tools refuse (mcp-report.ts).
          env: [{ name: AGENT_TURN, value: '1' }],
        },
      ]
    : [];

/**
 * A session id the bridge may write (on the `done` line and in the record) and the studio can
 * resume: exactly what the studio's `safeSession` (`prompt.ts`) accepts, a letter or digit then up
 * to 127 letters, digits, `_` or `-`. Any other fails the turn at once as `protocol`.
 */
export const isSessionId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id);

/** The session the turn works in, with the modes and settings the agent answered with. */
export interface OpenSession {
  id: string;
  modes: SessionModeState | null;
  configOptions: SessionConfigOption[];
  /** A new session for a chat with history: the history goes before the first prompt. */
  carryHistory: boolean;
}

/** Signed out when the agent says so through `auth/status`, when it offers that. */
export async function checkSignIn(
  agent: ClientContext,
  init: InitializeResponse,
  step: Step,
): Promise<void> {
  if (!init.agentCapabilities?.auth?.status) return;
  const status = await step(agent.request(methods.agent.auth.status, {}));
  if (status.state === 'unauthenticated') throw new TurnFailure('signedOut');
}

type Opened = { modes?: SessionModeState | null; configOptions?: SessionConfigOption[] | null };

function opening(agent: ClientContext, spec: AcpSpec, init: InitializeResponse) {
  const shared = { cwd: spec.cwd, mcpServers: mcpServers(spec) };
  const fresh = async (): Promise<Opened & { id: string; fresh: true }> => {
    const created: NewSessionResponse = await agent.request(methods.agent.session.new, shared);
    return { ...created, id: created.sessionId, fresh: true };
  };
  const old = spec.session;
  if (!old) return fresh;
  if (init.agentCapabilities?.sessionCapabilities?.resume)
    return async () => ({
      ...(await agent.request(methods.agent.session.resume, { sessionId: old, ...shared })),
      id: old,
      fresh: false,
    });
  if (init.agentCapabilities?.loadSession)
    return async () => ({
      ...(await agent.request(methods.agent.session.load, { sessionId: old, ...shared })),
      id: old,
      fresh: false,
    });
  if (spec.history === null) throw new TurnFailure('noResume');
  return fresh;
}

/**
 * The turn's session. Only a refused sign-in retries, once, with the studio's chosen method (or
 * the agent's sourced one) when the agent offers it.
 */
export async function openSession(
  agent: ClientContext,
  spec: AcpSpec,
  init: InitializeResponse,
  step: Step,
  authMethod: string | null = spec.authMethod,
): Promise<OpenSession> {
  const open = opening(agent, spec, init);
  let signedIn = false;
  for (;;) {
    try {
      const opened = await step(open());
      if (!isSessionId(opened.id)) throw new TurnFailure('protocol');
      return {
        id: opened.id,
        modes: opened.modes ?? null,
        configOptions: opened.configOptions ?? [],
        carryHistory: opened.fresh && spec.history !== null,
      };
    } catch (error) {
      if (!authRequired(error)) throw error;
      if (
        signedIn ||
        !authMethod ||
        !init.authMethods?.some((offered) => offered.id === authMethod)
      )
        throw new TurnFailure('signedOut');
      signedIn = true;
      await step(agent.request(methods.agent.authenticate, { methodId: authMethod })).catch(
        (failure: unknown) => {
          throw failure instanceof TurnFailure ? failure : new TurnFailure('signedOut');
        },
      );
    }
  }
}
