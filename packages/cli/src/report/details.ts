import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { arch, platform, release } from 'node:os';
import { join } from 'node:path';
import type { ReportStudioDraftBody } from '@buffcore/contracts/workbench';
import { readAgentsFile } from '../commands/agents-file.ts';
import { sharing } from '../usage.ts';
import { readLog } from '../usage-log.ts';
import { BUFFCORE_RELEASE } from '../version.ts';
import { trimStack } from './clean.ts';
import { reportT } from './words.ts';

/**
 * The facts a report's details list holds (C9), each cleaned WHOLE before any cut (a cut can split a
 * secret from what marks it).
 * Only these are read: never `.env` files, code, database rows, file contents or a prompt (the last
 * agent turn only when the person ticked it). Nothing here follows a link.
 */

export interface DetailSources {
  root: string;
  /** `ape`'s config folder, for the usage log and the sharing answer. */
  home?: string;
  env?: NodeJS.ProcessEnv;
  /** What only the studio's page knows. */
  client?: ReportStudioDraftBody['client'];
  lastTurn: boolean;
  /** The product's cleaner (`clean.ts`). */
  clean: (text: string) => string;
}

export const LOG_LINES = 50;
export const LOG_BYTES = 256 * 1024;
export const USAGE_EVENTS = 30;
export const STUDIO_ERRORS = 20;

const none = () => reportT('report.value.none');

/** A path inside the product with no link on the way (lstat); null when one is, or it is missing. */
export function unlinked(root: string, ...parts: string[]): string | null {
  let path = root;
  for (const part of parts) {
    path = join(path, part);
    try {
      if (lstatSync(path).isSymbolicLink()) return null;
    } catch {
      return null;
    }
  }
  return path;
}

/** The product's packages from the kit and their versions, from its `package.json`. */
function extensions(root: string): string {
  try {
    const file = unlinked(root, 'package.json');
    if (!file) return none();
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const kit = Object.entries(pkg.dependencies ?? {}).filter(([name]) =>
      /^@buffcore\/|^buffcore-/.test(name),
    );
    return kit.map(([name, version]) => `${name} ${version}`).join(', ') || none();
  } catch {
    return none();
  }
}

/**
 * The last lines of the studio server's log in the product's `.ape/server.log`. Nothing writes that
 * file yet, so the line honestly reads "none" until something does.
 */
function serverLog(root: string, clean: (text: string) => string): string {
  try {
    const file = unlinked(root, '.ape', 'server.log');
    if (!file) return none();
    // At most the file's last 256 KB, cleaned whole, then cut to its last lines.
    const text = readFileSync(file, 'utf8');
    return clean(text.slice(-LOG_BYTES)).trimEnd().split('\n').slice(-LOG_LINES).join('\n');
  } catch {
    return none();
  }
}

type Message = { from?: string; text?: string; comment?: boolean };

/** The newest chat's last turn: the person's last message and what the agent answered after it. */
export function lastTurnText(root: string): string {
  const folder = unlinked(root, '.ape', 'chats');
  if (!folder) return none();
  const newest = readdirSync(folder)
    .map((id) => unlinked(folder, id, 'chat.json'))
    .filter((file): file is string => !!file)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  if (!newest) return none();
  try {
    const { messages = [] } = JSON.parse(readFileSync(newest, 'utf8')) as { messages?: Message[] };
    const asked = messages.findLastIndex((m) => m.from === 'you' && !m.comment);
    if (asked < 0) return none();
    // `asked:` and `answered:` are the format the studio splits into its two blocks.
    return messages
      .slice(asked)
      .filter((m) => !m.comment && typeof m.text === 'string')
      .map((m) => `${m.from === 'you' ? 'asked' : 'answered'}: ${m.text}`)
      .join('\n\n');
  } catch {
    return none();
  }
}

/** The details list, key and raw value, in the sheet's order. */
export async function gatherDetails(sources: DetailSources): Promise<[string, string][]> {
  const { root, home, env = process.env, client, lastTurn, clean } = sources;
  const agents = await readAgentsFile(root).catch(() => null);
  const channel = BUFFCORE_RELEASE.includes('-') ? 'prerelease' : 'latest';
  const details: [string, string][] = [
    ['version', `${BUFFCORE_RELEASE} · ${channel}`],
    ['system', `${platform()} ${release()} · ${arch()} · Node ${process.versions.node}`],
  ];
  if (client)
    details.push(['browser', `${client.browser} · ${client.screen} · ${client.language}`]);
  const level = client?.level ?? agents?.level ?? 'guide';
  details.push(
    ['studio', client ? `${client.page} · ${level}` : `terminal · ${level}`],
    // Signed in is never guessed: nothing asks the agent, so the line says so.
    ['agent', agents?.default ? reportT('report.value.agent', { agent: agents.default }) : none()],
    ['extensions', extensions(root)],
    // Nothing probes the servers or the database: the line says so rather than guess.
    ['servers', reportT('report.value.unchecked')],
  );
  const errors = (client?.errors ?? []).slice(-STUDIO_ERRORS);
  details.push([
    'errors',
    errors.length
      ? errors
          .map(({ code, message, stack }) =>
            [clean(`${code}: ${message}`), stack && trimStack(clean(stack))]
              .filter(Boolean)
              .join('\n'),
          )
          .join('\n\n')
      : none(),
  ]);
  details.push(['log', serverLog(root, clean)]);
  if (sharing({ env, home }))
    details.push([
      'usage',
      readLog(home)
        .slice(-USAGE_EVENTS)
        .map(({ at, name, props }) => clean(`${at} ${name} ${JSON.stringify(props)}`))
        .join('\n') || none(),
    ]);
  if (lastTurn) details.push(['turn', lastTurnText(root)]);
  return details.map(([key, value]) => [key, clean(value)]);
}
