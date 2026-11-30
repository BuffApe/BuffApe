import { homedir } from 'node:os';
import type { ProductConfig } from '@buffcore/config';
import { Command } from 'commander';
import { describe, expect, it, vi } from 'vitest';
import { addServerCommands } from './commands/server/index.ts';
import { revokeIntakeScript, serverRevokeIntake } from './commands/server/revoke-intake.ts';
import { SCRIPT_COMMAND } from './commands/server/script.ts';
import { StepFailed } from './commands/server/ssh.ts';

function fakes() {
  const run = vi.fn().mockResolvedValue(undefined);
  const remote = vi.fn(() => run);
  const log = vi.fn();
  const product = vi.fn(async () => ({ name: 'shop' }) as ProductConfig);
  return { run, remote, log, product, root: '/product' };
}

describe('ape server revoke-intake', () => {
  it('names the server, uses SSH and the running image, and passes remote output through', async () => {
    const deps = fakes();
    await serverRevokeIntake('alpha', 'ape@192.0.2.10', { identity: '~/keys/lab' }, deps);
    expect(deps.product).toHaveBeenCalledExactlyOnceWith('/product');
    expect(deps.log).toHaveBeenCalledExactlyOnceWith(
      'Revoking intake keys of alpha on ape@192.0.2.10.',
    );
    expect(deps.remote).toHaveBeenCalledExactlyOnceWith('ape@192.0.2.10', `${homedir()}/keys/lab`);
    expect(deps.run).toHaveBeenCalledExactlyOnceWith(
      SCRIPT_COMMAND,
      revokeIntakeScript('shop', 'alpha'),
    );
    const script = String(deps.run.mock.calls[0]?.[1]);
    expect(script).toContain('cd /srv/shop');
    expect(script).toContain('if ! flock -n 9; then');
    expect(script).toContain(
      'Another deploy of shop is running on this server: run this one again once it ends.',
    );
    expect(script).toContain('api=$(docker compose ps -q api </dev/null)');
    expect(script).toContain(`image=$(docker inspect --format '{{.Image}}' "$api" </dev/null)`);
    expect(script).toContain(
      `printf 'services:\\n  ape:\\n    image: %s\\n' "$image" >"$override"`,
    );
    expect(script).toContain(
      'docker compose -f compose.yml -f "$override" run --rm -T ape intake revoke alpha </dev/null',
    );
    expect(script).not.toContain('docker tag');
    expect(script.indexOf('exit 1')).toBeLessThan(script.indexOf('ape intake revoke'));
  });

  it('preserves a remote refusal or failure', async () => {
    const deps = fakes();
    const failure = new StepFailed('ape@192.0.2.10', 1);
    deps.run.mockRejectedValueOnce(failure);
    await expect(serverRevokeIntake('alpha', 'ape@192.0.2.10', {}, deps)).rejects.toBe(failure);
  });

  it('refuses unsafe destinations, product names and extension names before SSH', async () => {
    const deps = fakes();
    for (const destination of ['', '-oProxyCommand=bad', 'a b']) {
      await expect(serverRevokeIntake('alpha', destination, {}, deps)).rejects.toThrow(
        /SSH destination/,
      );
    }
    for (const extension of ['-alpha', 'alpha;bad', 'Alpha', '@test/alpha']) {
      await expect(serverRevokeIntake(extension, 'ape@host', {}, deps)).rejects.toThrow(
        /extension key/,
      );
    }
    deps.product.mockResolvedValueOnce({ name: '../other' } as ProductConfig);
    await expect(serverRevokeIntake('alpha', 'ape@host', {}, deps)).rejects.toThrow(/product name/);
    expect(deps.remote).not.toHaveBeenCalled();
  });

  it('registers the extension and destination with the server commands', () => {
    const program = new Command('ape');
    addServerCommands(program);
    const server = program.commands.find((c) => c.name() === 'server');
    expect(server?.commands.map((c) => c.name())).toContain('setup');
    const revoke = server?.commands.find((c) => c.name() === 'revoke-intake');
    expect(revoke?.registeredArguments.map((a) => [a.name(), a.required])).toEqual([
      ['extension', true],
      ['destination', true],
    ]);
    expect(revoke?.options[0]?.long).toBe('--identity');
  });
});
