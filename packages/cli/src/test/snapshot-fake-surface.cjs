// A hermetic stand-in for a surface's dev server, for the worktree snapshot tests: `node this --port
// <n> [--host <h>] [--strictPort]`. It draws the scene it is asked for with the marker in its own
// folder's `marker.txt`, logs each request URL to `served.log` there, and shows its environment at
// `/__env`. A scene named `api` calls the API address it was given; `slow` answers its first request after 4 s; `move`
// commits on the branch and `edit` changes the tracked `notes.txt`, as a person might mid-run. Its
// process id and port are in `pid.txt` and `port.txt`.
const { createServer } = require('node:http');
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');

const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
};
let slowed = false;
const marker = existsSync('marker.txt') ? readFileSync('marker.txt', 'utf8').trim() : 'none';
const api = process.env.VITE_API_URL || process.env.EXPO_PUBLIC_API_URL || '';

const server = createServer((request, response) => {
  appendFileSync('served.log', `${request.url}\n`);
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/__env') {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(process.env));
    return;
  }
  if (url.pathname === '/__exit') {
    response.end('bye');
    setTimeout(() => process.exit(Number(url.searchParams.get('code'))), 50);
    return;
  }
  const key = url.searchParams.get('key');
  // A scene named `install` stands for a pnpm install that finishes while the run draws.
  if (key === 'install')
    appendFileSync(join(process.cwd(), '..', 'node_modules', '.modules.yaml'), '# installed\n');
  const locale = url.searchParams.get('locale') || 'en';
  const script =
    key === 'api' ? `fetch(${JSON.stringify(`${api}/api/things`)}).catch(function () {});` : '';
  if (key === 'move')
    spawnSync(
      'git',
      [
        '-c',
        'user.name=T',
        '-c',
        'user.email=t@example.test',
        'commit',
        '--allow-empty',
        '-qm',
        'moved',
      ],
      { stdio: 'ignore' },
    );
  if (key === 'edit') appendFileSync('notes.txt', 'edited\n');
  const send = () => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(
      `<!doctype html><html lang="${locale}"><body><div id="root"><p translate="no">Drawn ${key} ${marker}</p></div><script>${script}</script></body></html>`,
    );
  };
  if (key === 'slow' && !slowed) {
    slowed = true;
    setTimeout(send, 4000);
  } else send();
});
server.once('error', () => process.exit(1));
server.listen({ port: Number(arg('--port')), host: arg('--host') }, () => {
  writeFileSync('pid.txt', String(process.pid));
  writeFileSync('port.txt', String(arg('--port')));
});
