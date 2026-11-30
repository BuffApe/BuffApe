// The agent container's only way out, HTTPS to the hosts below, written by ape agents write from buffcore.config.ts's agents list
//: change the list and run it again, never this file.
import { createServer } from 'node:http';
import { connect } from 'node:net';

const ALLOWED = new Set([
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
]);

const proxy = createServer((_request, response) => {
  response.writeHead(403).end('Only HTTPS, through CONNECT.\n');
});
proxy.on('connect', (request, client, head) => {
  // A client may reset at any moment, refused or not: its error ends its own tunnel, never the proxy.
  let upstream;
  client.on('error', () => upstream?.destroy());
  const [host, port] = (request.url ?? '').split(':');
  if (!ALLOWED.has(host) || port !== '443') {
    console.log(`Refused ${request.url}`);
    client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  upstream = connect(443, host, () => {
    if (client.destroyed) return upstream.destroy();
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on('error', () => client.destroy());
});
proxy.listen(3128);
