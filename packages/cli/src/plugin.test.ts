import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isProductSkill } from './bundled.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const plugin = join(repo, 'plugins/buffcore');
const refresh = 'Run pnpm --filter @buffcore/cli plugin:skills to refresh the committed plugin.';
const fixtures: string[] = [];

function json(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Compare every file (including nested references), and notice extra empty directories too. */
function tree(root: string): Record<string, string | null> {
  const entries: Record<string, string | null> = {};
  if (!existsSync(root)) return entries;
  for (const path of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = join(path.parentPath, path.name);
    entries[relative(root, file)] = path.isDirectory() ? null : readFileSync(file, 'base64');
  }
  return entries;
}

function write(root: string, file: string, text: string) {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function fixture(): string {
  const parent = join(repo, '.ape');
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, 'lk2-plugin-'));
  fixtures.push(root);
  cpSync(join(repo, '.claude/skills'), join(root, '.claude/skills'), { recursive: true });
  cpSync(join(repo, 'packages/cli/scripts'), join(root, 'packages/cli/scripts'), {
    recursive: true,
  });
  cpSync(join(repo, 'packages/cli/package.json'), join(root, 'packages/cli/package.json'));
  return root;
}

function run(root: string, script = 'plugin-skills.mjs') {
  execFileSync(process.execPath, [join(root, 'packages/cli/scripts', script)], {
    cwd: root,
    stdio: 'pipe',
  });
}

afterAll(() => {
  for (const root of fixtures) rmSync(root, { recursive: true, force: true });
});

describe('the buffcore marketplace plugin', () => {
  let generated: string;
  beforeAll(() => {
    generated = fixture();
    run(generated);
  });

  it('has parseable manifests whose names and source agree, listing only buffcore', () => {
    const marketplace = json(join(repo, '.claude-plugin/marketplace.json'));
    const manifest = json(join(plugin, '.claude-plugin/plugin.json'));
    expect(marketplace).toEqual({
      name: 'buffcore',
      owner: { name: 'BuffCore' },
      plugins: [
        {
          name: manifest.name,
          source: './plugins/buffcore',
          description: expect.any(String),
        },
      ],
    });
    expect(manifest).toMatchObject({ name: 'buffcore', description: expect.any(String) });
  });

  it('runs ape mcp using the product-installed CLI, like the product template', () => {
    const config = json(join(plugin, '.mcp.json'));
    expect(config).toEqual(json(join(repo, 'packages/cli/templates/product/.mcp.json')));
    expect(config).toEqual({
      mcpServers: {
        ape: { command: 'node', args: ['node_modules/@buffcore/cli/bin/ape.mjs', 'mcp'] },
      },
    });
  });

  it('commits exactly the skills the generator writes, including reference files', () => {
    expect(tree(join(plugin, 'skills')), refresh).toEqual(
      tree(join(generated, 'plugins/buffcore/skills')),
    );
  });

  it('matches the CLI version, with a refresh command when it drifts', () => {
    expect(json(join(plugin, '.claude-plugin/plugin.json')).version, refresh).toBe(
      json(join(repo, 'packages/cli/package.json')).version,
    );
  });

  it('includes every product skill and neither repository-only skill', () => {
    const names = readdirSync(join(plugin, 'skills')).sort();
    expect(names).not.toContain('coordinate');
    expect(names).not.toContain('ape-release');
    expect(names).toEqual(readdirSync(join(repo, '.claude/skills')).filter(isProductSkill).sort());
  });

  it('refreshes versions, replaces changed files and removes obsolete skills', () => {
    const root = fixture();
    run(root);
    write(root, 'plugins/buffcore/skills/obsolete/SKILL.md', 'stale');
    write(root, 'plugins/buffcore/skills/ape-add-module/SKILL.md', 'stale');
    write(root, 'packages/cli/package.json', '{ "version": "9.9.9" }');
    run(root);
    expect(tree(join(root, 'plugins/buffcore/skills'))).toEqual(tree(join(plugin, 'skills')));
    expect(json(join(root, 'plugins/buffcore/.claude-plugin/plugin.json')).version).toBe('9.9.9');
  });

  it('bundles the same product skills for the CLI, excluding both repository-only skills', () => {
    const root = fixture();
    write(root, 'CHANGELOG.md', '# Fixture changelog');
    for (const name of ['EXTENSIONS.md', 'PROCESS.md', 'PROTOTYPE.md', 'WORKBENCH.md'])
      write(root, `docs/${name}`, `# ${name} [plan](plans/x.md)`);
    write(
      root,
      'packages/cli/dist/commands/ui/page.js',
      "export const builtPage = (folder) => folder + '/dist/ui/page.js';\n" +
        "export const bundlePage = async () => '// fixture page';\n",
    );
    run(root, 'bundle.mjs');
    expect(tree(join(root, 'packages/cli/skills'))).toEqual(tree(join(plugin, 'skills')));
    expect(readFileSync(join(root, 'packages/cli/CHANGELOG.md'), 'utf8')).toBe(
      '# Fixture changelog',
    );
    // The four documents a product's agent reads, a link to a file outside them as its words.
    expect(readFileSync(join(root, 'packages/cli/docs/PROCESS.md'), 'utf8')).toBe(
      '# PROCESS.md plan',
    );
    expect(readdirSync(join(root, 'packages/cli/docs')).sort()).toEqual([
      'EXTENSIONS.md',
      'PROCESS.md',
      'PROTOTYPE.md',
      'WORKBENCH.md',
    ]);
  });
});
