import type { Command } from 'commander';
import { type DeployOptions, deploy } from './deploy.ts';
import { deployLocal } from './deploy-local.ts';
import { report } from './deploy-result.ts';
import { addRevokeIntakeCommand } from './revoke-intake.ts';
import { type SetupOptions, serverSetup } from './setup.ts';

/** `ape server setup` and `ape deploy`: production servers (ARCHITECTURE.md, environments and deployment). */
export function addServerCommands(program: Command): void {
  const server = program.command('server').description('Production servers');
  addRevokeIntakeCommand(server);
  server
    .command('setup <destination>')
    .description(
      'Make a plain Ubuntu server (an SSH destination) ready to run the product: Docker, Caddy with HTTPS, a firewall, its Postgres and Redis, the backup cron',
    )
    .option('--domain <name>', "the product's domain: HTTPS from Let's Encrypt (production)")
    .option(
      '--network-only <address>',
      "an address only your network reaches: HTTPS from Caddy's own certificate authority",
    )
    .option(
      '--env <file>',
      'production settings and secrets (default .env.production); setup adds the secrets it can make',
    )
    .option('-i, --identity <file>', 'the SSH key, as ssh -i')
    .action((destination: string, options: SetupOptions) => serverSetup(destination, options));

  program
    .command('deploy [destination]')
    .description(
      "Ship the product to a server ape server setup prepared: the image built from the commit, a backup, migrations (BuffCore's first), restart, health, and the previous image again if the new one fails",
    )
    .option('-i, --identity <file>', 'the SSH key, as ssh -i')
    .option(
      '--local <image>',
      'on the server itself: deploy this image, already on it, with the same steps (needs --approval)',
    )
    .option('--approval <file>', 'with --local: the signed approval of exactly that image')
    .option(
      '--accept-newer-content',
      'go back anyway over published records a newer release saved: their newer blocks show as nothing until it returns',
    )
    .option(
      '--json',
      'one line of JSON for tools; exit code 0 deployed, 1 failed, 2 rolled back, 3 refused',
    )
    .action(
      async (
        destination: string | undefined,
        options: DeployOptions & { local?: string; approval?: string },
      ) => {
        if (Boolean(destination) === Boolean(options.local) || (options.local && !options.approval))
          throw new Error(
            'Name a server (ape deploy <ssh destination>), or deploy here with --local <image> --approval <file>.',
          );
        const result = options.local
          ? await deployLocal(options.local, {
              approval: options.approval as string,
              json: Boolean(options.json),
              acceptNewerContent: Boolean(options.acceptNewerContent),
            })
          : await deploy(destination as string, options);
        report(result, Boolean(options.json));
      },
    );
}
