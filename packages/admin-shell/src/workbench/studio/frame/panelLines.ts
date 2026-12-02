import type { Chat } from '@buffcore/contracts/workbench';
import type { AgentMessage } from '../types.ts';

/** Optional facts keep stored chats and hosts' existing messages compatible. */
export type PanelMessage = AgentMessage &
  Pick<Chat['messages'][number], 'tool' | 'permission' | 'end' | 'detail'> & {
    agent?: string;
    permissionRepeated?: boolean;
  };

/** Fold adjacent successful reads by the same author, without changing stored calls or refusals. */
export function panelLines(messages: readonly PanelMessage[], first = 0) {
  const lines: { message: PanelMessage; position: number }[] = [];
  const folders = new Set<string>();
  for (const message of messages.slice(0, first)) {
    if (message.permission && message.detail) folders.add(message.permission.path);
  }
  for (const [index, message] of messages.slice(first).entries()) {
    const position = first + index;
    if (message.permission && message.detail) {
      const path = message.permission.path;
      lines.push({ message: { ...message, permissionRepeated: folders.has(path) }, position });
      folders.add(path);
      continue;
    }
    const previous = lines.at(-1);
    const last = previous?.message;
    if (
      previous &&
      message.tool?.verb === 'read' &&
      !message.tool.refused &&
      last?.tool?.verb === 'read' &&
      !last.tool.refused &&
      last.agent === message.agent
    ) {
      previous.message = {
        ...last,
        tool: { ...last.tool, targets: [...last.tool.targets, ...message.tool.targets] },
      };
    } else lines.push({ message, position });
  }
  return lines;
}

/** A turn's time in the reader's language: seconds under a minute, then a clock's 2:05. */
export function turnTime(seconds: number, locale: string): string {
  if (seconds < 60)
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: 'second',
      unitDisplay: 'short',
    }).format(seconds);
  const two = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 });
  return `${new Intl.NumberFormat(locale).format(Math.floor(seconds / 60))}:${two.format(seconds % 60)}`;
}

/**
 * Paths and commands that name private settings or keys: never shown or sent back in a message.
 * It covers the product's own deny list (.claude/settings.json) and the studio's linked-read deny
 * list, LINKED_SECRETS in packages/cli/src/commands/ui/chat/linked.ts (`.env*`, `.secrets/`, keys,
 * dumps, databases, `.git/`), and may hide a little more. No shared list is importable here, so this
 * one is local; panelLines.test.ts fails when a LINKED_SECRETS entry is not hidden.
 */
const PRIVATE_TARGET =
  /\.env|\.secrets|\.git[/\\]|\.(pem|key|p12|pfx|dump|db|sqlite)\b|id_(rsa|dsa|ecdsa|ed25519)|api[_-]?key|private[_-]?key|secret|credential|token|process\.env|\$env:/i;
export const isPrivateTarget = (targets: readonly string[]) =>
  targets.some((target) => PRIVATE_TARGET.test(target));

/**
 * The marks the CLI leaves where it scrubbed a command (diagnosticText in
 * packages/cli/src/commands/ui/chat/detail.ts, then redactText in packages/server/src/redact.ts).
 * A target holding one no longer names the operation that was refused.
 */
const REDACTION_MARK = /\[(?:redacted|email|key|token|jwt|number)\]/;
export const isRedactedTarget = (targets: readonly string[]) =>
  targets.some((target) => REDACTION_MARK.test(target));

/**
 * The last call the agent was refused, when the person has not answered it yet: nothing from the
 * person after it, the agent not running, and no permission notice (it has its own two buttons).
 * A call a limit refused has its own card, with nothing to ask again.
 */
export function refusedCall(
  lines: readonly PanelMessage[],
  running: boolean | undefined,
): { tool: NonNullable<PanelMessage['tool']>; completed: boolean } | undefined {
  if (running) return undefined;
  const at = lines.findLastIndex((m) => m.tool?.refused && !m.tool.limit);
  if (at < 0) return undefined;
  const after = lines.slice(at + 1);
  if (after.some((m) => m.from === 'you' || m.permission)) return undefined;
  const tool = lines[at]?.tool;
  // The server marks stopped and failed turns alike; an agent's own words are no end record.
  const end = after.find((m) => m.end)?.end;
  return tool ? { tool, completed: !!end && !end.failed } : undefined;
}
