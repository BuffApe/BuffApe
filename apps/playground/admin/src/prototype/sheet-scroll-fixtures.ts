// The admin half of a static export, built and served in memory without app/API fallbacks.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import type { openPage } from '../../../../../packages/cli/src/commands/prototype/browser.ts';

type Output = {
  output: { fileName: string; type: string; code?: string; source?: string | Uint8Array }[];
};

export async function serveStaticExport(page: Awaited<ReturnType<typeof openPage>>, base: string) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  let result: Output[];
  try {
    result = [
      await build({
        root: fileURLToPath(new URL('../..', import.meta.url)),
        base: '/prototype/',
        envFile: false,
        logLevel: 'silent',
        build: { write: false },
      }),
    ].flat() as Output[];
  } finally {
    process.env.NODE_ENV = previous;
  }
  const files = new Map(
    result
      .flatMap((bundle) => bundle.output)
      .map((file) => [
        `/prototype/${file.fileName}`,
        file.type === 'chunk' ? file.code : file.source,
      ]),
  );
  await page.route(`${base}**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = files.get(path === '/prototype/_scene/' ? '/prototype/index.html' : path);
    if (body === undefined) return route.fulfill({ status: 404, body: 'Missing static file' });
    const contentType = path.endsWith('.js')
      ? 'text/javascript'
      : path.endsWith('.css')
        ? 'text/css'
        : 'text/html';
    await route.fulfill({ body: typeof body === 'string' ? body : Buffer.from(body), contentType });
  });
}
