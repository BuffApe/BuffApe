// `ape ui`: the workbench, a local page for one person that runs `ape` commands and shows their
// results (docs/WORKBENCH.md). It listens on 127.0.0.1 only and opens the browser at an address
// that carries a token made for this run.
import { spawn } from 'node:child_process';
import type { Server } from 'node:http';
import { CONSOLE_LANGUAGES, type ConsoleLanguage, createI18n, fileCode } from '@buffcore/i18n';
import { type Command, InvalidArgumentError } from 'commander';
import { findRoot, loadEnv, loadProduct } from '../../project.ts';
import { retryWaiting } from '../../report/send.ts';
import { flushUsage } from '../../usage.ts';
import { studioOpened } from '../../usage-events.ts';
import { startSweeps } from '../worktree-sweep.ts';
import { reapLeftAgents } from './chat/acp/leftovers.ts';
import { studioRepo } from './chat/acp-launch.ts';
import { FreshLooks } from './chat/fresh.ts';
import { freshRoutes } from './chat/fresh-routes.ts';
import { hostLaunchedEnv } from './chat/host-launched.ts';
import { TurnMigrations } from './chat/migration-turn.ts';
import { agentStart } from './chat/process.ts';
import { chatRoutes } from './chat/routes.ts';
import { installShutdown } from './chat/shutdown.ts';
import { ChatEngine } from './chat/turn.ts';
import { holds } from './chat/turn-owner.ts';
import { type LocalCode, localCode } from './code.ts';
import { contentRoutes } from './content-routes.ts';
import { newToken } from './guard.ts';
import { en } from './index.en.ts';
import { es } from './index.es.ts';
import { startLocalViewer } from './local-viewer.ts';
import { pageScript } from './page.ts';
import { readProductPlan } from './product-plan.ts';
import { defaultStudioPort, localStudioOrigin } from './prototype-origin.ts';
import { Runner } from './runner.ts';
import { createUiServer, listenLocal, type Plan } from './server.ts';
import { Stack } from './stack.ts';
import { studioRoutes } from './studio-routes.ts';
import { studioState } from './studio-state.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const t = (key: string, values?: Record<string, string | number>, locale?: string) =>
  messages.t(
    locale ?? (/^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en'),
    key,
    values,
  );

export interface UiOptions {
  port?: string;
  open?: boolean;
  studio?: boolean;
  lang?: string;
}

/** `--lang`: one of the studio's nine languages, `zh-CN` and `pt-BR` naming the `zh` and `pt` files. */
export function uiLocale(value: string): ConsoleLanguage {
  const code = fileCode(value);
  const nine: readonly string[] = CONSOLE_LANGUAGES;
  if (nine.includes(code)) return code as ConsoleLanguage;
  throw new InvalidArgumentError(t('ui.lang.invalid'));
}

/** Open an address in the person's browser. */
function openBrowser(url: string): void {
  const [file, args] =
    process.platform === 'win32'
      ? ['explorer', [url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(file, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

/**
 * The environment `ape ui` was started with, copied before the product's `.env` is loaded (it is
 * what agent turns get), then the product's settings. Only that copy can turn on the host-launched
 * mode: a value an agent writes into the product's `.env` never counts.
 */
export function uiEnvironment(root: string) {
  const agentEnvironment = { ...process.env };
  const env = loadEnv(root);
  return { agentEnvironment, env, hostLaunched: hostLaunchedEnv(agentEnvironment) };
}

export async function ui(options: UiOptions): Promise<void> {
  const locale = options.lang === undefined ? undefined : uiLocale(options.lang);
  if (options.studio) console.log(t('ui.studio.noop', undefined, locale));
  const root = findRoot();
  // The person's Git identity is read now, so the first page rarely waits for it.
  startLocalViewer(root);
  const { agentEnvironment, env, hostLaunched } = uiEnvironment(root);
  const { name } = await loadProduct(root);
  const port = options.port ? Number(options.port) : defaultStudioPort(env.APE_API_PORT);
  const token = newToken();
  const code = localCode((event) => console.log(t(`ui.code.${event}`, undefined, locale)));
  // The terminal speaks English and Spanish; the studio any of the nine.
  const migrations = new TurnMigrations(root, env, locale && (locale === 'es' ? 'es' : 'en'));
  const fresh = new FreshLooks(root, agentStart(root, agentEnvironment));
  // The repository the ACP turns' checks pin to, found before any agent runs.
  const repo = await studioRepo(root);
  const chats = new ChatEngine(root, { environment: agentEnvironment, migrations, fresh, repo });
  // On Autopilot a second look's findings go to the step's chat as one turn.
  fresh.connect(chats);
  await chats.ready;
  const reaped = await reapLeftAgents();
  if (reaped > 0) console.log(t('ui.reaped', { count: reaped }, locale));
  // Merged, clean, unused change worktrees go now and after each merge.
  startSweeps(root);
  void studioOpened(root).catch(() => undefined);
  // Reports that waited for the home go once now (never a loop).
  void retryWaiting(root).catch(() => undefined);
  const stack = new Stack(root, {
    app: env.APE_APP_URL,
    admin: env.APE_ADMIN_URL,
    api: env.APE_API_URL,
  });
  let plan: Plan = { changes: [], seeds: [], prototypeHome: false };
  const refreshPlan = async (): Promise<Plan> => (plan = await readProductPlan(root));
  void refreshPlan();
  const runner = new Runner(root);
  const facts = { product: name, stack, runner, plan: () => plan };
  const routes = studioRoutes(
    root,
    studioState(root, facts, undefined, (id) => holds(chats, id), true),
    true,
  );
  const server = createUiServer({
    turnMigrations: migrations,
    contained: false,
    // A host that starts `ape ui` under its own trusted launcher sets APE_HOST_LAUNCHED=1.
    hostLaunched,
    token,
    code,
    product: name,
    script: () => pageScript(undefined, locale),
    stack,
    runner,
    plan: () => plan,
    refreshPlan,
    routes: [
      ...routes,
      ...chatRoutes(chats),
      ...freshRoutes(fresh, root, chats),
      ...contentRoutes(root),
    ],
    onFullSnapshot: (source, report) => void fresh.afterSnapshot(source, report),
  });
  await openStudio(server, port, token, code, options, locale);
  keepStudio(server, stack, chats, migrations, fresh);
}

function keepStudio(
  server: Server,
  stack: Stack,
  chats: ChatEngine,
  migrations: TurnMigrations,
  fresh: FreshLooks,
): void {
  server.once('close', () => {
    fresh.close();
    void chats.stopAll();
  });
  void stack.check();
  setInterval(() => void stack.check(), 2000).unref();
  installShutdown({
    close: () => {
      server.close();
    },
    release: () => stack.release(),
    stop: async () => {
      fresh.close();
      await Promise.all([
        chats.shutdown(),
        migrations.idle(),
        flushUsage({}, 2000).catch(() => undefined),
      ]);
    },
    force: () => {
      fresh.close();
      return chats.stopAll(true);
    },
  });
}

async function openStudio(
  server: Server,
  port: number,
  token: string,
  code: LocalCode,
  options: UiOptions,
  locale?: string,
): Promise<void> {
  const listening = await listenLocal(server, port);
  const origin = localStudioOrigin(listening);
  const url = `${origin}/?token=${token}`;
  console.log(t('ui.address', { url }, locale));
  code.print((code) => console.log(t('ui.code.print', { code, minutes: 5 }, locale)));
  if (options.open !== false) openBrowser(url);
}

/** `ape ui [--port <n>] [--no-open] [--lang <code>]` on the CLI's program. */
export function addUiCommand(program: Command): void {
  program
    .command('ui')
    .description(t('ui.description'))
    .option('--port <n>', t('ui.port'))
    .option('--no-open', t('ui.noOpen'))
    .option('--studio', t('ui.studio.noop'))
    .option('--lang <code>', t('ui.lang'), uiLocale)
    .action((options: UiOptions) => ui(options));
}
