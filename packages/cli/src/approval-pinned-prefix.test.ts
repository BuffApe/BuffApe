import { afterEach, expect, it, vi } from 'vitest';
import {
  MilestoneVersionsPending,
  requireLegacyChangeAt,
} from './commands/prototype/milestone-key.ts';
import { hostGit } from './commands/safe-git.ts';
import { brief } from './test/milestone-fixture.ts';

// The prefix is read through ape's safe git helper: its stdout comes back untouched.
vi.mock('./commands/safe-git.ts', async (original) => ({
  ...(await original<typeof import('./commands/safe-git.ts')>()),
  hostGit: vi.fn(),
}));
afterEach(() => vi.clearAllMocks());
function read(prefix: string, newline: string, mode: string, width = 40, milestone = 'M-001') {
  vi.mocked(hostGit).mockResolvedValue(`${prefix}${newline}`);
  const header = brief('C-001', milestone);
  const directory = `${prefix}plan/changes/`;
  return requireLegacyChangeAt('/fake/product', 'C-001', 'ref', async (_cwd, args) => {
    // Model the real adapters: a prefix requested through this callback loses its whitespace.
    if (args[0] === 'rev-parse') return `${prefix}${newline}`.trim();
    if (args[0] === 'ls-tree')
      return args.at(-1) === directory
        ? `${mode} blob ${'a'.repeat(width)} ${Buffer.byteLength(header)}\t${directory}C-001-x.md\0`
        : '';
    if (args[0] === 'show') return header;
    throw new Error('Unexpected Git read');
  });
}
it.each([
  ['', '\n'],
  ['products/shop/', '\n'],
  [' products/shop/', '\n'],
  [' products/shop/', '\r\n'],
  ['shop /', '\n'],
])(
  'preserves prefix %j with terminator %j for keyed files and tracked links',
  async (prefix, newline) => {
    for (const mode of ['100644', '120000'])
      await expect(read(prefix, newline, mode)).rejects.toThrow(MilestoneVersionsPending);
    expect(hostGit).toHaveBeenCalledWith('/fake/product', ['rev-parse', '--show-prefix']);
  },
);
it('accepts a SHA-256 tree entry for a legacy header', async () => {
  await expect(read('', '\n', '100644', 64, 'First')).resolves.toBeUndefined();
});
