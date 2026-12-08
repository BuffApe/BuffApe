// What the CLI ships besides its code, copied from the repository at build time: BuffCore's agent
// product skills for `ape create`, the changelog, whose upgrade notes `ape upgrade` reads, and the
// guides a product's agent reads (`docs/`). All are ignored by git: `.claude/skills`,
// `CHANGELOG.md` and `docs/` stay the one place they are edited.
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { copyProductDocs } from './product-docs.mjs';
import { copyProductSkills } from './product-skills.mjs';

const cli = new URL('../', import.meta.url);
const repo = new URL('../../../', import.meta.url);

copyProductSkills(
  fileURLToPath(new URL('.claude/skills', repo)),
  fileURLToPath(new URL('skills', cli)),
);
cpSync(new URL('CHANGELOG.md', repo), new URL('CHANGELOG.md', cli));
copyProductDocs(fileURLToPath(new URL('docs', repo)), fileURLToPath(new URL('docs', cli)));

// The workbench's page (`ape ui`), bundled from the admin shell, so the published CLI doesn't
// depend on it: `dist/ui/page.js` and its language chunks, from the code the build just compiled.
const { writeBuiltPage } = await import('../dist/commands/ui/page.js');
await writeBuiltPage(fileURLToPath(cli));
