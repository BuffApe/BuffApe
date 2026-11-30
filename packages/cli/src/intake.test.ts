import { AppError } from '@buffcore/server';
import { Command } from 'commander';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addIntakeCommands, intakeOrphans, intakeRevoke } from './commands/intake.ts';
import type { openApp } from './project.ts';

const connect = vi.hoisted(() => ({
  loaded: false,
  listOrphanIntakeKeys: vi.fn(),
  revokeOrphanIntakeKeys: vi.fn(),
}));
const { listOrphanIntakeKeys, revokeOrphanIntakeKeys } = connect;
vi.mock('@buffcore/modules/connect', () => {
  connect.loaded = true;
  return connect;
});

it('does not load connect when a plain command registers intake but runs another action', async () => {
  const program = new Command('ape');
  addIntakeCommands(program);
  const action = vi.fn();
  program.command('plain').action(action);
  await program.parseAsync(['plain'], { from: 'user' });
  expect(action).toHaveBeenCalledOnce();
  expect(connect.loaded).toBe(false);
});

describe('release intake commands', () => {
  const ctx = { actor: { kind: 'system', id: 'system' } };
  const close = vi.fn();
  const open = vi.fn<typeof openApp>();
  const log = vi.fn();
  const warn = vi.fn();
  const deps = { root: '/release', open, log, warn };
  beforeEach(() => {
    vi.resetAllMocks();
    open.mockResolvedValue({ ctx: () => ctx, close } as unknown as Awaited<
      ReturnType<typeof openApp>
    >);
    vi.mocked(listOrphanIntakeKeys).mockResolvedValue([]);
    vi.mocked(revokeOrphanIntakeKeys).mockResolvedValue(2);
  });

  it('opens this release, prints names, formatted counts and the explicit command, then closes', async () => {
    vi.mocked(listOrphanIntakeKeys).mockResolvedValue([{ extension: 'alpha', count: 1200 }]);
    await intakeOrphans(deps);
    expect(open).toHaveBeenCalledExactlyOnceWith('/release');
    expect(listOrphanIntakeKeys).toHaveBeenCalledExactlyOnceWith(ctx);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      `Warning: alpha holds ${new Intl.NumberFormat().format(1200)} intake key(s) not yet revoked; run ape server revoke-intake alpha <destination>.`,
    );
    expect(close).toHaveBeenCalledOnce();
    expect(revokeOrphanIntakeKeys).not.toHaveBeenCalled();
  });

  it('prints nothing without orphans', async () => {
    await intakeOrphans(deps);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it('emits only names and counts for the deploy to turn into words', async () => {
    const rows = [{ extension: 'alpha', count: 3 }];
    listOrphanIntakeKeys.mockResolvedValue(rows);
    await intakeOrphans(deps, true);
    expect(log).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ intakeOrphans: rows }));
    expect(warn).not.toHaveBeenCalled();
    expect(revokeOrphanIntakeKeys).not.toHaveBeenCalled();
  });

  it('distinguishes an empty JSON check from a failed open, read or close without failing', async () => {
    await intakeOrphans(deps, true);
    expect(log).toHaveBeenCalledExactlyOnceWith('{"intakeOrphans":[]}');
    for (const failure of ['open', 'read', 'close']) {
      log.mockClear();
      const error = new Error('private-database-secret');
      if (failure === 'open') open.mockRejectedValueOnce(error);
      if (failure === 'read') listOrphanIntakeKeys.mockRejectedValueOnce(error);
      if (failure === 'close') close.mockRejectedValueOnce(error);
      await expect(intakeOrphans(deps, true)).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledExactlyOnceWith('{"intakeOrphans":null}');
      expect(warn).not.toHaveBeenCalled();
    }
  });

  it('warns and succeeds if opening, reading or closing fails, with no raw error material', async () => {
    const secret = new Error('private-database-secret');
    for (const failure of ['open', 'read', 'close']) {
      if (failure === 'open') open.mockRejectedValueOnce(secret);
      if (failure === 'read') vi.mocked(listOrphanIntakeKeys).mockRejectedValueOnce(secret);
      if (failure === 'close') close.mockRejectedValueOnce(secret);
      await expect(intakeOrphans(deps)).resolves.toBeUndefined();
    }
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Run ape intake orphans in the running release on the server.'),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret.message);
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('revokes through connect as the system and prints the count', async () => {
    await intakeRevoke('alpha', deps);
    expect(revokeOrphanIntakeKeys).toHaveBeenCalledExactlyOnceWith(ctx, 'alpha');
    expect(log).toHaveBeenCalledExactlyOnceWith('Revoked 2 intake key(s) of alpha.');
    expect(close).toHaveBeenCalledOnce();
  });

  it('explains composed and unknown refusals and always closes', async () => {
    vi.mocked(revokeOrphanIntakeKeys).mockRejectedValueOnce(new AppError('conflict'));
    await expect(intakeRevoke('alpha', deps)).rejects.toThrow(/alpha.*console section/);
    vi.mocked(revokeOrphanIntakeKeys).mockRejectedValueOnce(new AppError('not_found'));
    await expect(intakeRevoke('unknown', deps)).rejects.toThrow(/No intake keys.*unknown/);
    const failure = new Error('maintenance failed');
    vi.mocked(revokeOrphanIntakeKeys).mockRejectedValueOnce(failure);
    await expect(intakeRevoke('alpha', deps)).rejects.toBe(failure);
    expect(close).toHaveBeenCalledTimes(3);
    expect(log).not.toHaveBeenCalled();
  });

  it('registers both release-image commands', () => {
    const program = new Command('ape');
    addIntakeCommands(program);
    const intake = program.commands.find((c) => c.name() === 'intake');
    expect(intake?.commands.map((c) => c.name())).toEqual(['orphans', 'revoke']);
    expect(intake?.commands[1]?.registeredArguments.map((a) => [a.name(), a.required])).toEqual([
      ['extension', true],
    ]);
  });
});
