// The coding agent's container: the repository mounted and nothing else from this
// computer, the list's secrets hidden over it, and the network limited to a proxy that lets HTTPS
// reach the package registry and the agents' own services, nothing else. ape writes these three
// files from here (`ape agents write`); `ape agents run` starts them.
import { NODE_IMAGE } from '../server/image.ts';

/** Node with git, by its digest (the full image: git and build tools, which slim lacks). */
export const AGENT_IMAGE =
  'node:24.20.0@sha256:be23f54a88d34e8824c741b19b91064094f92c1c97b194144bfc8b50d67258e2';

/** The agents' command-line tools, each the newest at least two weeks old when W11 was built. */
export const AGENT_CLIS = [
  '@anthropic-ai/claude-code@2.1.293',
  '@openai/codex@0.161.0',
  'opencode-ai@1.18.35',
];

/**
 * Where the agent may connect: the package registry, and each agent's own service and sign-in
 * (without them it can't work at all). Exact names, HTTPS only.
 */
export const ALLOWED_HOSTS = [
  'registry.npmjs.org',
  'api.anthropic.com',
  'claude.ai',
  'platform.claude.com',
  'console.anthropic.com',
  'api.openai.com',
  'auth.openai.com',
  'chatgpt.com',
  'opencode.ai',
  'models.dev',
];

/** The folder the three files are written to, from the repository's root. */
export const CONTAINER_DIR = 'infra/agent';

/** A file's first lines, as comments: what it is and where it comes from. */
export const writtenBy = (what: string, mark = '#') =>
  `${mark} ${what}, written by ape agents write from buffcore.config.ts's agents list\n${mark}: change the list and run it again, never this file.`;

export function composeFile(): string {
  return `${writtenBy("The coding agent's container")}
# Start it with \`pnpm ape agents run\`: it hides the list's secrets over the repository, which
# \`docker compose\` alone would not.
services:
  agent:
    build: .
    working_dir: /work
    volumes:
      # The repository, and nothing else from this computer.
      - ../..:/work
      # The agent's own home (its sign-in and settings), kept between runs.
      - home:/home/node
    environment:
      HTTPS_PROXY: http://proxy:3128
      HTTP_PROXY: http://proxy:3128
      https_proxy: http://proxy:3128
      http_proxy: http://proxy:3128
      NO_PROXY: localhost,127.0.0.1
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
    networks: [inside]
    depends_on: [proxy]
  # The only way out: HTTPS to the hosts proxy.mjs names.
  proxy:
    image: ${NODE_IMAGE}
    command: [node, /proxy.mjs]
    volumes:
      - ./proxy.mjs:/proxy.mjs:ro
    networks: [inside, outside]
volumes:
  home:
networks:
  # No route out of it: the agent reaches only the proxy.
  inside:
    internal: true
  outside:
`;
}

export function dockerfile(pnpm: string): string {
  return `${writtenBy("The coding agent's image")}
FROM ${AGENT_IMAGE}
# Codex reads the repository's .codex/config.toml only in a folder it trusts.
RUN npm install --global --no-fund --no-audit pnpm@${pnpm} ${AGENT_CLIS.join(' ')} \\
 && mkdir -p /home/node/.codex \\
 && printf '[projects."/work"]\\ntrust_level = "trusted"\\n' > /home/node/.codex/config.toml \\
 && chown -R node:node /home/node
USER node
WORKDIR /work
`;
}

export function proxyFile(): string {
  return `${writtenBy("The agent container's only way out, HTTPS to the hosts below", '//')}
import { createServer } from 'node:http';
import { connect } from 'node:net';

const ALLOWED = new Set([
${ALLOWED_HOSTS.map((host) => `  '${host}',`).join('\n')}
]);

const proxy = createServer((_request, response) => {
  response.writeHead(403).end('Only HTTPS, through CONNECT.\\n');
});
proxy.on('connect', (request, client, head) => {
  // A client may reset at any moment, refused or not: its error ends its own tunnel, never the proxy.
  let upstream;
  client.on('error', () => upstream?.destroy());
  const [host, port] = (request.url ?? '').split(':');
  if (!ALLOWED.has(host) || port !== '443') {
    console.log(\`Refused \${request.url}\`);
    client.end('HTTP/1.1 403 Forbidden\\r\\n\\r\\n');
    return;
  }
  upstream = connect(443, host, () => {
    if (client.destroyed) return upstream.destroy();
    client.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n');
    upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on('error', () => client.destroy());
});
proxy.listen(3128);
`;
}
