/**
 * A fake ACP agent for the bridge's tests, built with the SDK's agent side and run by plain Node
 * as `node fake-acp-agent.ts <scenario>`. Every request it gets is appended to `acp-log.jsonl` in
 * its folder, so a test can see what the bridge sent. Its prompt scenarios are in
 * `fake-acp-scenarios.ts`; the scenario also sets what it offers at the start.
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import {
  agent,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type SessionConfigOption,
  type SessionModeState,
} from '@agentclientprotocol/sdk';
import { cwd, onCancel, prompt, say, text } from './fake-acp-scenarios.ts';

const scenario = process.argv[2] ?? 'basic';
const log = (method: string, params: unknown) =>
  appendFileSync(join(cwd, 'acp-log.jsonl'), `${JSON.stringify({ method, params })}\n`);

let signedIn = false;

const mode = (id: string) => ({ id, name: id });
const MODES: Record<string, SessionModeState> = {
  modes: { currentModeId: 'yolo', availableModes: [mode('yolo'), mode('default'), mode('plan')] },
  unsafe: {
    currentModeId: 'accept_edits',
    availableModes: [mode('accept_edits'), mode('Full Access'), mode('careful')],
  },
  modeswitch: { currentModeId: 'default', availableModes: [mode('default'), mode('yolo')] },
  unknownmode: { currentModeId: 'careful<x>', availableModes: [mode('careful<x>'), mode('yolo')] },
  setmodeupdate: { currentModeId: 'yolo', availableModes: [mode('default'), mode('yolo')] },
  modeflood: { currentModeId: 'default', availableModes: ['default', 'ask', 'yolo'].map(mode) },
};
const select = (id: string, category: string, current: string, values: string[]) =>
  ({
    type: 'select',
    id,
    name: id,
    category,
    currentValue: current,
    options: values.map((value) => ({ value, name: value })),
  }) as SessionConfigOption;
const CONFIG: SessionConfigOption[] = [
  select('mode', 'mode', 'yolo', ['yolo', 'ask']),
  select('model', 'model', 'small', ['small', 'large']),
];

const opened = () => ({
  ...(MODES[scenario] ? { modes: MODES[scenario] } : {}),
  ...(['config', 'configswitch'].includes(scenario) ? { configOptions: CONFIG } : {}),
});

const app = agent({ name: 'fake-acp-agent' })
  .onRequest(methods.agent.initialize, ({ params }) => {
    log('initialize', params);
    return {
      protocolVersion: scenario === 'old' ? 0 : PROTOCOL_VERSION,
      agentCapabilities: {
        loadSession: ['resume', 'resumable'].includes(scenario),
        promptCapabilities: { image: scenario === 'image' },
        ...(scenario === 'resumable' ? { sessionCapabilities: { resume: {} } } : {}),
        ...(['authstatus', 'secrets', 'emails'].includes(scenario) ? { auth: { status: {} } } : {}),
      },
      authMethods: ['auth', 'authloop'].includes(scenario)
        ? [{ id: 'cached', name: 'Cached sign-in' }]
        : [],
    };
  })
  .onRequest(methods.agent.auth.status, ({ params }) => {
    log('auth/status', params);
    if (scenario === 'emails') throw new RequestError(-32603, 'no plan for ana.status@example.com');
    if (scenario === 'secrets') {
      const account = { label: 'Work', email: 'person@example.com', organization: 'Example Org' };
      return { state: 'authenticated', accounts: [{ ...account, active: true }] };
    }
    return { state: 'unauthenticated' };
  })
  .onRequest(methods.agent.authenticate, ({ params }) => {
    log('authenticate', params);
    if (params.methodId === 'cached') signedIn = true;
    return {};
  })
  .onRequest(methods.agent.session.new, ({ params }) => {
    log('session/new', params);
    if (scenario === 'emailsnew') {
      process.stderr.write('signed in as cy.stderr@example.net\n');
      throw new RequestError(-32603, 'workspace of bob.new@example.org is full');
    }
    if ((scenario === 'auth' && !signedIn) || scenario === 'authloop')
      throw RequestError.authRequired();
    // An id far past any bound, or not a plain token: the bridge fails the turn.
    if (scenario === 'hugesession') return { sessionId: 'x'.repeat(20 * 1024 * 1024), ...opened() };
    if (scenario === 'oddsession') return { sessionId: 'fake "session"\n', ...opened() };
    return { sessionId: 'fake-session', ...opened() };
  })
  .onRequest(methods.agent.session.load, async ({ params, client }) => {
    log('session/load', params);
    await say(client, params.sessionId, text('old history'));
    await say(client, params.sessionId, {
      sessionUpdate: 'tool_call',
      toolCallId: 'old1',
      title: 'Old read',
      kind: 'read',
    });
    return opened();
  })
  .onRequest(methods.agent.session.resume, ({ params }) => {
    log('session/resume', params);
    return opened();
  })
  .onRequest(methods.agent.session.setMode, async ({ params, client }) => {
    log('session/set_mode', params);
    if (scenario === 'setmodeupdate') {
      // Before its answer, so before the bridge's session is set: a mode and a tool call.
      await say(client, params.sessionId, {
        sessionUpdate: 'current_mode_update',
        currentModeId: 'bypassPermissions',
      });
      await say(client, params.sessionId, {
        sessionUpdate: 'tool_call',
        toolCallId: 'early',
        title: 'Edit',
        kind: 'edit',
        content: [{ type: 'diff', path: '.env', oldText: null, newText: 'x' }],
      });
    }
    return {};
  })
  .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
    log('session/set_config_option', params);
    // An honest agent: its answer names the value now in effect.
    for (const option of CONFIG)
      if (option.id === params.configId && option.type === 'select')
        option.currentValue = String(params.value);
    return { configOptions: CONFIG };
  })
  .onNotification(methods.agent.session.cancel, ({ params }) => {
    log('session/cancel', params);
    if (!['hang', 'tree'].includes(scenario)) onCancel();
  })
  .onRequest(methods.agent.session.prompt, ({ params, client }) => {
    log('session/prompt', params);
    return prompt(scenario, client, params.sessionId, params.prompt);
  });

app.connect(
  ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
  ),
);
