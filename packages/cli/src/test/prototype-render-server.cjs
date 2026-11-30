// Hermetic development-server child used by SP2. No product data or outside requests.
const { createServer } = require('node:http');
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const key = url.searchParams.get('key');
  const locale = url.searchParams.get('locale') || 'en';
  let script = '';
  // Each scene draws its own key: scenes that look exactly alike are a problem.
  let root = `<p translate="no">Drawn ${key}</p>`;
  if (key === 'faint') root = '<p style="color:#ddd;background:#fff" translate="no">Faint text</p>';
  if (key === 'throws') script = 'throw new Error("Widget exploded planted-secret");';
  if (key === 'console') script = 'console.error("Widget could not mount planted-secret");';
  if (['throws', 'console', 'never'].includes(key)) root = '';
  if (key === 'fonts')
    script = 'Object.defineProperty(document.fonts, "ready", { value: new Promise(() => {}) });';
  if (key === 'busy') script = 'while (true) {}';
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(
    `<!doctype html><html lang="${locale}"><body><div id="root">${root}</div><script>${script}</script></body></html>`,
  );
});
server.listen(0, '127.0.0.1', () => process.send(server.address().port));
process.on('message', () => server.close(() => process.exit(0)));
