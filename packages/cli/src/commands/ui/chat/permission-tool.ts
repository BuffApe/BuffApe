/**
 * The permission prompt tool a Claude turn calls (`--permission-prompt-tool`) when a call needs an
 * answer: a tiny stdio MCP server with one tool, `ask`. Run by plain Node, as
 * `node permission-tool.ts <channel>`, it hands the call to the studio over the turn's own local
 * channel and waits for the person. Only the studio answers; the tool never decides, and it always
 * returns the agent's own input unchanged on an allow.
 */
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { limitText } from './limits.ts';

interface Answer {
  allow: boolean;
  message?: string;
}

const channel = process.argv[2] ?? '';
const send = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

/** One call, one connection: the studio's first line back is the answer. */
function askStudio(tool: string, input: unknown): Promise<Answer> {
  const unanswered = { allow: false, message: limitText('limits.ended', { parts: tool }) };
  return new Promise((resolve) => {
    let text = '';
    const socket = connect(channel);
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify({ tool, input })}\n`));
    socket.on('data', (chunk: string) => {
      text += chunk;
      if (!text.includes('\n')) return;
      socket.end();
      try {
        const answer = JSON.parse(text.slice(0, text.indexOf('\n'))) as Answer;
        resolve(
          answer.allow === true ? { allow: true } : { ...unanswered, ...answer, allow: false },
        );
      } catch {
        resolve(unanswered);
      }
    });
    socket.on('error', () => resolve(unanswered));
    socket.on('close', () => resolve(unanswered));
  });
}

const TOOL = {
  name: 'ask',
  description: "Asks the studio's person to allow a tool call.",
  inputSchema: {
    type: 'object',
    properties: {
      tool_name: { type: 'string' },
      input: { type: 'object' },
      tool_use_id: { type: 'string' },
    },
    required: ['tool_name', 'input'],
  },
};

async function call(id: unknown, params: { arguments?: { tool_name?: unknown; input?: unknown } }) {
  const tool = typeof params.arguments?.tool_name === 'string' ? params.arguments.tool_name : '';
  const input = params.arguments?.input ?? {};
  const answer = await askStudio(tool, input);
  const body = answer.allow
    ? { behavior: 'allow', updatedInput: input }
    : { behavior: 'deny', message: answer.message };
  send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(body) }] } });
}

createInterface({ input: process.stdin }).on('line', (line) => {
  let message: { id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params = {} } = message;
  if (method === 'initialize')
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'ape-permission', version: '1' },
      },
    });
  if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: [TOOL] } });
  if (method === 'tools/call' && params.name === 'ask') return void call(id, params);
  // Anything else asked (a ping, an empty list) gets an empty answer, as the spike proved.
  if (id !== undefined) send({ jsonrpc: '2.0', id, result: {} });
});
