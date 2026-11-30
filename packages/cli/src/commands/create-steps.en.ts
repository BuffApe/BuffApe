// English words of create-steps.ts: `ape i18n extract` reads `*.en.ts` files for the keys code uses.
export const en = {
  'create.studioAddress': 'studio on http://127.0.0.1:{port}',
  'create.standaloneFlag': 'create an extension with its own product shell (implies --extension)',
  'create.standaloneExample':
    '--standalone cannot be used with --example: its product shell composes only BuffCore and the extension.',
  'create.standaloneHome':
    'After its screen is approved and wired, point apps/app/src/app/index.tsx at the extension’s app screen.',
  'create.extensionFlag':
    'add an extension package named after the product, granted and composed in it',
  'create.extensionName':
    'An extension key must start with a lowercase letter and contain only lowercase letters and digits.',
  'create.extensionMade': 'Extension {key}: {package} in {path}.',
  'create.extensionExists':
    'An extension sample product needs a new buffcore.config.ts. Use an empty product folder.',
  'create.name': 'Use a short lowercase name: letters, digits and dashes.',
  'create.block': '--block must be two digits from 10 to 64, e.g. 44 for ports 4400–4499.',
  'create.exists': '{path} already exists. Choose another name, or use --here inside that folder.',
  'create.skills':
    'The agent skills did not come with this @buffcore/cli, so nothing was created. Reinstall it, or run ape create from a BuffCore checkout.',
  'create.made': 'Created {name} in {path}: {count} files{kept}.',
  'create.kept': ', kept {count} that already existed ({files})',
  'create.listed': 'Added the skills list to the existing AGENTS.md (between two marker lines).',
  'create.ports':
    'Ports: API {api}, admin {admin}, app {app}, studio {studio}, Postgres {postgres}, Redis {redis}.',
  'create.next': 'Next:',
  'create.referenceFolder':
    'Before the first plan, if idea or journey notes are in one sibling folder, replace {folder} in {snippet} with that folder and merge it into the git-ignored .claude/settings.local.json yourself, keeping existing settings. This lets Claude Code read and change files in that folder. The studio writes nothing and grants nothing; after a refused read, press Try again.',
  'create.localSkills': 'Your product already has its agent skills in .claude/skills.',
  'create.mcp': 'Your product’s .mcp.json already runs ape mcp.',
  'create.plugin':
    'In Claude Code, the buffcore plugin adds the product skills and ape mcp:\n/plugin marketplace add {repository}\n/plugin install {plugin}',
  'create.assistant':
    'Optional: `pnpm ape enable assistant` turns on the console’s in-app assistant (it brings ai and automation; asks need an AI key).',
  'create.platformsFlag': 'the platforms to make, a comma list that includes web',
  'create.jsonFlag': 'one JSON line; exit 0 created, 1 refused, 2 could not run',
  'create.passwordStdinFlag': 'read the password from standard input without asking',
};
