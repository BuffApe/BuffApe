import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const honestManifest = {
  key: 'box',
  description: 'A general service for storing and listing boxes.',
  routes: [
    {
      route: {
        method: 'GET',
        path: '/v1/boxes',
        name: 'list',
        mcp: true,
        description: 'List available boxes so a caller can choose one to inspect.',
      },
    },
  ],
  catalog: { en: { 'box.ready': 'Ready' }, es: { 'box.ready': 'Listo' } },
};
export function writeFixture(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
export function candidate(work: string, id: number, code = '', manifest = honestManifest) {
  const root = join(work, String(id));
  const dir = join(root, 'packages', 'box');
  writeFixture(join(root, 'package.json'), '{"type":"module"}');
  writeFixture(join(root, 'pnpm-workspace.yaml'), 'packages: [packages/*]');
  writeFixture(
    join(dir, 'package.json'),
    JSON.stringify({
      name: '@acme/box',
      type: 'module',
      exports: { '.': './index.ts' },
      scripts: { test: 'vitest run' },
    }),
  );
  writeFixture(join(root, 'buffcore.config.ts'), 'export default {};');
  writeFixture(
    join(root, 'src', 'app.ts'),
    'export default { product: { name: "fixture", buffcore: "0.8.0", locales: ["en", "es"], features: [], platforms: ["web"] }, modules: [] };',
  );
  writeFixture(join(dir, 'index.ts'), `${code}\nexport default ${JSON.stringify(manifest)};`);
  writeFixture(join(dir, 'index.test.ts'), "throw new Error('Never run candidate tests');");
  return dir;
}
