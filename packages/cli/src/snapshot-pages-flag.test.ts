import { Command } from 'commander';
import { afterEach, expect, it, vi } from 'vitest';
import { addPrototypeCommand } from './commands/prototype/index.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';

vi.mock('./commands/prototype/snapshot-command.ts', () => ({ snapshot: vi.fn() }));

afterEach(() => vi.mocked(snapshot).mockClear());

const parse = (...args: string[]) => {
  const cli = new Command();
  cli.exitOverride();
  addPrototypeCommand(cli);
  return cli.parseAsync(['prototype', 'snapshot', ...args], { from: 'user' });
};

it('hands --pages to the snapshot as a number, and nothing when it is absent', async () => {
  await parse('--pages', '4');
  expect(snapshot).toHaveBeenLastCalledWith({ pages: 4 });
  await parse();
  expect(snapshot).toHaveBeenLastCalledWith({});
});

it.each(['0', '5', 'abc'])(
  'refuses --pages %s with exit code 2 and starts nothing',
  async (value) => {
    const refused = await parse('--pages', value).catch((error: unknown) => error);
    expect(refused).toMatchObject({ exitCode: 2 });
    expect(String((refused as Error).message)).toContain('--pages');
    expect(snapshot).not.toHaveBeenCalled();
  },
);

it('lists --pages in the help', () => {
  const cli = new Command();
  addPrototypeCommand(cli);
  const help = cli.commands[0]?.commands.find((c) => c.name() === 'snapshot')?.helpInformation();
  expect(help).toContain('--pages <n>');
});
