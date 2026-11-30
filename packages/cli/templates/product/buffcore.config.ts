import { defineProduct } from '@buffcore/config';

/** What {{name}} uses from BuffCore. Turning a feature on is a plan decision: `pnpm ape enable <feature>`. */
export default defineProduct({
  name: '{{name}}',
  buffcore: '{{buffcore}}',
  platforms: ['web', 'ios', 'android'],
  locales: ['en', 'es'],
  features: [],
  // Runs beside the API in `ape dev`: the jobs modules queue with `enqueue`.
  processes: [{ name: 'worker', entry: 'src/worker.ts' }],
  // Limits for coding agents: what they may not read, what a person approves at merge
  // (the checks), and who. `pnpm ape agents write` writes their container and settings from it.
  agents: {
    hidden: [
      '.env',
      '.env.*',
      '!.env.example',
      '.secrets/',
      '*.pem',
      '*.key',
      '*.p12',
      '*.pfx',
      'id_rsa',
      'id_ed25519',
      '*.dump',
      '*.db',
      '*.sqlite',
    ],
    protected: [
      '/plan/places.json',
      '/AGENTS.md',
      '/package.json',
      '/turbo.json',
      '/biome.json',
      '/tsconfig.base.json',
      '/vitest.shared.ts',
      '/.github/',
      '/.githooks/',
      '/secrets-allow.txt',
    ],
    owners: [],
  },
});
