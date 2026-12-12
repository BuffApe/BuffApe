import { defineProduct } from '@buffcore/config';

/** The playground: BuffCore's reference product. It turns on every feature BuffCore has. */
export default defineProduct({
  name: 'playground',
  buffcore: '0.8.0',
  platforms: ['web', 'ios', 'android'],
  locales: ['en', 'es'],
  features: [
    'ai',
    'profiles',
    'realtime',
    'generation',
    // v0.5: shared devices with a gate, consent, push and the in-app list, uploads.
    'devices',
    'consent',
    // Safety flags: a note with the test phrase, and the "Something felt wrong" report.
    'safety',
    'push',
    'in-app-notifications',
    'uploads',
    // v0.6: AI drafts behind dials and the weekly summary, analytics, API keys and the MCP server,
    // and the AI gateway over HTTP. The intake example's contact allowance is below.
    'automation',
    'assistant',
    'analytics',
    'api-keys',
    'mcp-server',
    'ai-gateway',
    // v0.7: a machine key an account holds for one note signs in that note's machine.
    'machine-keys',
    // v0.7: members connect their own AI clients and keys; listing and deleting notes is offered.
    'user-door',
    // v0.8: connected mailboxes for an extension to use (functions only, no routes).
    'mailboxes',
  ],
  // Members may also sign in with an emailed code; sessions keep BuffCore's defaults.
  signIn: { methods: ['password', 'email-code'] },
  // This example uses synthetic members only: their form contacts may reach the assistant and
  // outside MCP clients to propose a campaign. Other sensitive kinds stay inside the product.
  connect: { allowOut: ['contact'] },
  // The worker runs jobs: generation runs, replay comparisons, the notes' jobs, uploads, privacy,
  // pages, drafted replies and the weekly summary.
  processes: [{ name: 'worker', entry: 'src/worker.ts' }],
  // What each extension may do, written by `ape add` after showing it (EXTENSIONS.md).
  extensions: {
    feedback: { package: '@buffcore/feedback', reads: ['content'], hosts: [] },
    waitlist: { package: '@buffcore/waitlist', reads: ['contact'], hosts: [] },
    payments: { package: '@buffcore/payments', reads: ['contact'], hosts: ['api.stripe.com'] },
    affiliates: { package: '@buffcore/affiliates', reads: ['contact'], hosts: [] },
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
    site: { package: '@buffcore/site', reads: [], hosts: [] },
  },
  // The package that answers the product's root (/); the admin console opens at /app (ape add).
  root: 'site',
  // BuffCore's limits for coding agents, for the whole repository: what they may not
  // read, what a person approves at merge (the checks AGENTS.md section 4 names), and who.
  // `pnpm ape agents write` writes their container and settings from it.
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
      '/apps/playground/plan/places.json',
      '/AGENTS.md',
      '/package.json',
      '/turbo.json',
      '/biome.json',
      '/tsconfig.base.json',
      '/vitest.shared.ts',
      '/.github/',
      '/.githooks/',
      '/scripts/check-*.mjs',
      '/packages/cli/src/commands/size.ts',
      '/packages/cli/src/commands/check*.ts',
      '/packages/cli/src/commands/boundaries.ts',
      '/packages/cli/src/commands/migrate-check.ts',
      '/packages/cli/src/commands/migration-removals.ts',
      '/packages/cli/src/commands/agents/',
      '/packages/cli/src/commands/server/image-check.ts',
      'redact.test.ts',
      '/packages/modules/src/ai/candidates.test.ts',
      'kernel-nouns.test.ts',
      'actor-kinds.test.ts',
      'kernel-packages.test.ts',
      '/packages/modules/src/rules/decide.test.ts',
      '/packages/modules/src/automation/dials.test.ts',
      '/packages/modules/src/ops/status.test.ts',
      '/packages/server/src/health.test.ts',
      '/packages/cli/templates/product/_biome.json',
      '/packages/cli/templates/product/.githooks/',
      '/packages/cli/templates/product/.github/',
      '/packages/cli/templates/product/infra/agent/',
    ],
    owners: ['@buffape/maintainers'],
  },
});
