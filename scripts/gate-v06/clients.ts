// The clients other programs use, loaded from where BuffCore's own tests find them (the root has
// no dependencies of its own): the MCP SDK's client, as Claude Code and MCP Inspector use it, and
// the AI SDK with its OpenAI provider, as another app calling the gateway would.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const fromModules = createRequire(new URL('../../packages/modules/package.json', import.meta.url));
// biome-ignore lint/suspicious/noExplicitAny: loaded at run time; the gate checks what they answer
const load = (name: string): Promise<any> => import(pathToFileURL(fromModules.resolve(name)).href);

export const mcpClient = async () => ({
  ...(await load('@modelcontextprotocol/sdk/client/index.js')),
  ...(await load('@modelcontextprotocol/sdk/client/streamableHttp.js')),
  ...(await load('@modelcontextprotocol/sdk/client/auth.js')),
});

export const aiSdk = async () => ({
  ...(await load('ai')),
  ...(await load('@ai-sdk/openai')),
});
