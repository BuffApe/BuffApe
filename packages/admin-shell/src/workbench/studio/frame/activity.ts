// What the agent is doing now, in plain words: the running turn's latest call, by its kind (the
// verb every agent's calls share), with the file or site named when its name is plain.
import { isPrivateTarget, isRedactedTarget, type PanelMessage } from './panelLines.ts';

export type ActivityKey =
  | 'start'
  | 'thinking'
  | 'read'
  | 'readMany'
  | 'readSome'
  | 'edit'
  | 'editSome'
  | 'write'
  | 'writeSome'
  | 'search'
  | 'web'
  | 'webSearch'
  | 'run'
  | 'tests'
  | 'checks'
  | 'design'
  | 'install'
  | 'plan'
  | 'other';

/** One line's key under `studio.frame.activity.*`, with the name or count it shows. */
export interface Activity {
  key: ActivityKey;
  name?: string;
  count?: number;
}

type Tool = NonNullable<PanelMessage['tool']>;

/** A file's own name when it reads plainly: no secret, scrub mark, control character or odd length. */
export function plainName(target: string | undefined): string | undefined {
  if (!target || isPrivateTarget([target]) || isRedactedTarget([target])) return undefined;
  const name = target.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
  return /^[^\s\p{Cc}\p{Cf}]{1,60}$/u.test(name) && /\w/.test(name) ? name : undefined;
}

/** A page's site, when the target is a web address. */
function site(target: string | undefined): string | undefined {
  if (!target || isPrivateTarget([target]) || isRedactedTarget([target])) return undefined;
  try {
    const { protocol, hostname } = new URL(target);
    return /^https?:$/.test(protocol) && hostname ? hostname.replace(/^www\./, '') : undefined;
  } catch {
    return undefined;
  }
}

/** A command, by what it is for when that is plain; any other command just runs. */
const COMMANDS: [ActivityKey, RegExp][] = [
  ['design', /\b(?:prototype\s+snapshot|design\s+(?:check|diff)|screenshots?)\b/i],
  ['tests', /\b(?:test|tests|vitest|jest|playwright\s+test|pytest)\b/i],
  ['checks', /\b(?:typecheck|tsc|lint|biome|eslint|verify|check)\b/i],
  ['install', /\b(?:pnpm|npm|yarn|bun)\s+(?:install|i|add|ci)\b/i],
];

/** A tool the shared verbs don't name, by its own name (to-do lists, the studio's checks). */
const OTHERS: [ActivityKey, RegExp][] = [
  ['plan', /todo|update_plan|plan/i],
  ['design', /prototype_snapshot|design_check|design_diff|prototype_compare/i],
  ['tests', /run_tests/i],
  ['web', /fetch|web/i],
];

/** A call on files: one plain name, a count of many reads, or the files unnamed. */
function files(tool: Tool, one: ActivityKey, some: ActivityKey, many?: ActivityKey): Activity {
  const count = tool.targets.length;
  if (count > 1) return many ? { key: many, count } : { key: some };
  const name = plainName(tool.targets[0]);
  return name ? { key: one, name } : { key: some };
}

function toolActivity(tool: Tool): Activity {
  switch (tool.verb) {
    case 'read':
      return files(tool, 'read', 'readSome', 'readMany');
    case 'edit':
      return files(tool, 'edit', 'editSome');
    case 'write':
      return files(tool, 'write', 'writeSome');
    case 'search':
      return { key: 'search' };
    case 'fetch': {
      const name = site(tool.targets[0]);
      return name ? { key: 'web', name } : { key: 'webSearch' };
    }
    case 'ran': {
      const command = tool.targets[0] ?? '';
      return { key: COMMANDS.find(([, words]) => words.test(command))?.[0] ?? 'run' };
    }
    default: {
      const key = OTHERS.find(([, words]) => words.test(tool.targets[0] ?? ''))?.[0];
      return key === 'web' ? { key: 'webSearch' } : { key: key ?? 'other' };
    }
  }
}

/**
 * The running turn's activity: its latest call, or "thinking" after the agent's own words, or
 * "getting started" before anything. Only this turn counts: lines after the person's last message.
 */
export function activityOf(messages: readonly PanelMessage[]): Activity {
  const start = messages.findLastIndex((message) => message.from === 'you');
  const latest = messages
    .slice(start + 1)
    .findLast((message) => message.tool || (message.from === 'agent' && message.text));
  if (!latest) return { key: 'start' };
  return latest.tool ? toolActivity(latest.tool) : { key: 'thinking' };
}
