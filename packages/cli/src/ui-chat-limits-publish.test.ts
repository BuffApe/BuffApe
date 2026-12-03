import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mentionedLimit } from './commands/ui/chat/limit-mentions.ts';
import { crossedLimit, hookAnswer, limitReason, refusalLimit } from './commands/ui/chat/limits.ts';
import { LIMIT_COMMANDS } from './commands/ui/chat/planning-limits.ts';

// Publishing a package or a release is a person's step: refused at every level, in every wrapper
// the limits read, while the ordinary reads of the same tools still run.
const cwd = resolve('/work/product');
const bash = (command: string) => crossedLimit('Bash', { command }, cwd);
const pwsh = (command: string) => crossedLimit('PowerShell', { command }, cwd);
const enc = (text: string) => Buffer.from(text, 'utf16le').toString('base64');

// npm resolves a shortened command name: from `pu`, it can only mean `publish`.
const SHORT = ['npm pu', 'npm pub', 'npm publ', 'npm publi', 'npm publis'];
const PACKAGES = ['npm publish', 'pnpm publish', 'yarn publish', 'yarn npm publish', ...SHORT];
const RELEASES = [
  'create v1',
  'new v1',
  'upload v1 a.tgz',
  'edit v1 --draft',
  'delete v1 --yes',
].map((rest) => `gh release ${rest}`);
/** Each command inside every wrapper the limits read. */
const wrappers = (command: string): [string, string][] => [
  ['B', command],
  ['B', `sh -c '${command}'`],
  ['B', `bash -lc "${command}"`],
  ['B', `bash -o pipefail -c "${command}"`],
  ['B', `npx ${command}`],
  ['B', `pnpm exec ${command}`],
  ['B', `pnpm dlx ${command}`],
  ['B', `env NODE_ENV=production ${command}`],
  ['B', `FOO=1 ${command}`],
  ['B', `echo x | xargs ${command}`],
  ['B', `cmd /c "${command}"`],
  ['B', `cmd /c ${command}`],
  ['B', `powershell -Command "${command}"`],
  ['B', `pwsh -NoProfile -c "${command}"`],
  ['B', `pwsh -EncodedCommand ${enc(command)}`],
  ['P', `iex "${command}"`],
  ['P', `Invoke-Expression '${command}'`],
  ['P', `& ${command}`],
  ['B', `eval "${command}"`],
  ['B', `pnpm build && ${command}`],
  ['B', `echo $(${command})`],
  ['B', `cat <<EOF\n$(${command})\nEOF`],
  ['B', `cat > notes.md <<'EOF'\nx\nEOF\n${command}`],
  ['B', `bash -c "sh -c '${command}'"`],
];
const read = ([shell, command]: [string, string]) => (shell === 'B' ? bash : pwsh)(command);

describe('publishing a package', () => {
  it.each(PACKAGES)('refuses `%s` in every wrapper', (command) => {
    for (const shaped of wrappers(command))
      expect(read(shaped), shaped[1]).toMatchObject({ decision: 'deny', kind: 'publish' });
  });

  it('reads options before the subcommand, a prefix, a version and escapes', () => {
    for (const command of [
      'npm --registry https://registry.example.test publish',
      'npm --prefix packages/a publish',
      'npm publish --prefix packages/a --access public',
      'pnpm -C packages/a publish',
      'pnpm --filter @x/a publish --no-git-checks',
      'pnpm -r publish',
      'yarn --cwd packages/a publish',
      'yarn workspace a npm publish',
      'npx npm@10 publish',
      'pnpm dlx pnpm@latest publish',
      '/usr/local/bin/npm publish',
      'npm.cmd publish',
      'NPM PUBLISH',
      'npm pub\\lish',
      'npm \\\npublish',
      'cmd /c npm pu^blish',
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'publish' });
    expect(pwsh('npm pu`blish')).toMatchObject({ kind: 'publish' });
  });

  it('names itself in the refusal', () => {
    const limit = bash('pnpm build && npm publish --access public');
    expect(limit).toMatchObject({ part: 'npm publish --access public' });
    expect(limitReason(limit as NonNullable<typeof limit>)).toBe(
      '`npm publish --access public` is not allowed here: publishing a package stays with a person, from their own terminal.',
    );
  });
});

describe('publishing a release', () => {
  it.each(RELEASES)('refuses `%s` in every wrapper', (command) => {
    for (const shaped of wrappers(command))
      expect(read(shaped), shaped[1]).toMatchObject({ decision: 'deny', kind: 'release' });
  });

  it('reads the repository option and its value wherever they stand', () => {
    for (const command of [
      'gh -R owner/repo release create v1',
      'gh --repo owner/repo release upload v1 a.tgz',
      'gh release -R owner/repo delete v1',
      'gh release delete-asset v1 a.tgz',
      'gh.exe release edit v1',
      'GH RELEASE CREATE v1',
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'release' });
    const limit = bash('gh release create v1 --notes x');
    expect(limitReason(limit as NonNullable<typeof limit>)).toContain('publishing a release');
  });
});

describe('the ordinary reads of the same tools', () => {
  it('still run without a card', () => {
    for (const command of [
      'npm view react version',
      'npm ls',
      'npm --registry https://registry.example.test view react',
      'pnpm install',
      'pnpm install --offline --frozen-lockfile',
      'pnpm vitest run src/publish.test.ts',
      'pnpm --filter publish-docs build',
      'yarn install',
      'gh release list',
      'gh release view v1',
      'gh -R owner/repo release list',
      'gh pr view 12',
      'gh pr list',
    ])
      expect(bash(command), command).toBeUndefined();
  });
});

describe('the fail-safe for shapes the parse cannot follow', () => {
  it('sends them to the card, naming the publishing command', () => {
    for (const [command, mention] of [
      ['echo "npm publish" | sh', undefined],
      ["sh <<'EOF'\nnpm publish\nEOF", undefined],
      ['bash <<EOF\ngh release create v1\nEOF', undefined],
      ["sh <<< 'pnpm publish'", undefined],
      ['npm $(echo publish)', 'npm publish'],
      ['x=publish; npm $x', 'npm publish'],
      ['pnpm run publish', 'pnpm publish'],
      ['gh release $(echo create) v1', 'gh release'],
      ['gh release $(echo new) v1', 'gh release'],
      ['npm $(echo pub)', 'npm publish'],
      ['git commit -m "npm publish later"', 'npm publish'],
    ] as const) {
      const limit = bash(command);
      expect(limit, command).toMatchObject({ decision: 'ask', kind: 'unsure' });
      if (mention) expect(limit?.mention, command).toBe(mention);
    }
    expect(mentionedLimit('yarn npm pub"lish"', cwd)).toBe('yarn publish');
    expect(mentionedLimit('gh release view v1', cwd)).toBeUndefined();
    expect(mentionedLimit('pnpm vitest run src\\publish.test.ts', cwd)).toBeUndefined();
  });
});

describe('the hook, the chat card and the deny rules', () => {
  it('the hook refuses publishing at every level, Never ask included', () => {
    for (const command of ['npm publish', 'gh release create v1'])
      expect(
        hookAnswer(JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }), 'design'),
      ).toMatchObject({ decision: 'deny' });
  });

  it("reads the hook's own sentence back from a refused result, in either language", () => {
    const sentence = (command: string) => {
      const limit = bash(command);
      return limitReason(limit as NonNullable<typeof limit>);
    };
    expect(refusalLimit(sentence('sh -c "npm publish"'))).toBe('publish');
    expect(
      refusalLimit(JSON.stringify([{ type: 'text', text: sentence('gh release new v1') }])),
    ).toBe('release');
    expect(refusalLimit(sentence('git push'))).toBe('push');
    expect(
      refusalLimit(
        '`npm publish` no está permitido aquí: publicar un paquete queda en manos de una persona, desde su propia terminal.',
      ),
    ).toBe('publish');
    expect(refusalLimit('Exit code 1: npm ERR! 403 Forbidden')).toBeUndefined();
    expect(refusalLimit(sentence('curl https://example.test'))).toBeUndefined();
  });

  it('OpenCode and planning turns deny the same commands by prefix', () => {
    for (const command of [...PACKAGES, ...RELEASES.map((r) => r.split(' ').slice(0, 3).join(' '))])
      expect(LIMIT_COMMANDS).toContain(command);
  });

  it("a value-taking option's value and help alone are not publishing", () => {
    for (const command of [
      'pnpm --filter publish build',
      'pnpm -F publish build',
      'npm --prefix publish test',
      'npm -C publish run build',
      'npm --workspace publish run build',
      'npm -w publish run build',
      'pnpm -C publish build',
      'pnpm --dir=publish build',
      'yarn --cwd publish build',
      'pnpm publish --help',
      'npm publish -h',
      'npm pub --help',
      'gh release create --help',
      'gh release new -h',
      'npm help publish',
      'gh -R publish/repo release list',
    ])
      expect(bash(command), command).toBeUndefined();
    // The value is skipped, the subcommand after it still counts; help with more words does not.
    for (const command of [
      'npm -w publish publish',
      'npm -C publish publish',
      'pnpm -C publish publish',
      'npm --prefix x pub',
      'pnpm publish --help --no-git-checks',
      'gh release create v1 --notes --help',
      'pnpm publish --help; pnpm publish',
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: expect.any(String) });
    // An option the reading does not know: its next word is the subcommand, and the text still asks.
    expect(bash('npm --someday x publish')).toMatchObject({
      decision: 'ask',
      mention: 'npm publish',
    });
    expect(bash('npm --prefix $(echo publish)')).toMatchObject({ decision: 'ask' });
  });
});

describe('bun, lerna, changesets and gh api releases', () => {
  const MORE = [
    'bun publish',
    'lerna publish',
    'lerna publish from-package --yes',
    'changeset publish',
    'bunx changeset publish',
    'npx @changesets/cli publish',
    'pnpm changeset publish',
    'yarn lerna publish',
  ];
  const API = [
    'gh api repos/o/r/releases -f tag_name=v1',
    'gh api -X POST repos/o/r/releases',
    'gh api -XPATCH repos/{owner}/{repo}/releases/1',
    'gh api --method=DELETE /repos/o/r/releases/1',
    'gh api --method put repos/o/r/releases/1',
    'gh api repos/o/r/releases/1 -F draft=false',
    'gh api repos/o/r/releases --raw-field name=x',
    'gh api https://uploads.github.com/repos/o/r/releases/1/assets?name=a.tgz --input a.tgz',
    'gh -R o/r api -H Accept:x -X post repos/o/r/releases/generate-notes',
    'gh api repos/o/r/%72eleases -f tag_name=v1',
  ];

  it.each(MORE)('refuses `%s` in every wrapper', (command) => {
    for (const shaped of wrappers(command))
      expect(read(shaped), shaped[1]).toMatchObject({ decision: 'deny', kind: 'publish' });
  });

  it.each(API)('refuses `%s` in every wrapper', (command) => {
    for (const shaped of wrappers(command))
      expect(read(shaped), shaped[1]).toMatchObject({ decision: 'deny', kind: 'release' });
  });

  it('names publishing a release in the refusal', () => {
    const limit = bash('gh api -X POST repos/o/r/releases');
    expect(limitReason(limit as NonNullable<typeof limit>)).toContain('publishing a release');
  });

  it('their reads, other calls and help still run', () => {
    for (const command of [
      'gh api repos/o/r/releases',
      'gh api repos/o/r/releases/latest',
      'gh api -X GET repos/o/r/releases -f per_page=5',
      'gh api --method HEAD repos/o/r/releases/1',
      'gh api repos/o/r/releases --jq .[0].tag_name',
      'gh api repos/o/r/pulls -f title=x',
      'gh api -X POST repos/o/r/issues -f title=release',
      'bun publish --help',
      'bun install',
      'bun run build',
      'lerna run build',
      'lerna list',
      'changeset version',
      'changeset status',
      'pnpm changeset',
    ])
      expect(bash(command), command).toBeUndefined();
  });

  it('the fail-safe sends shapes the parse misses to the card', () => {
    for (const [command, mention] of [
      ['gh api $(echo -X POST) repos/o/r/releases', 'gh api releases'],
      ['bun $(echo publish)', 'bun publish'],
      ['lerna $(echo publish)', 'lerna publish'],
    ] as const)
      expect(bash(command), command).toMatchObject({ decision: 'ask', mention });
    // A method the reading cannot know is not a read.
    expect(bash('m=GET; gh api -X $m repos/o/r/releases')).toMatchObject({ kind: 'release' });
    expect(mentionedLimit('gh api -X GET repos/o/r/releases -f per_page=5', cwd)).toBeUndefined();
  });

  it('OpenCode and planning turns deny the package commands by prefix', () => {
    for (const command of ['bun publish', 'lerna publish', 'changeset publish'])
      expect(LIMIT_COMMANDS).toContain(command);
  });
});
