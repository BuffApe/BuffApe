import type { CommandSpec } from './commands.ts';

/** A store ID: dotted words, never an option (`ape` applies its own, stricter rule and says why). */
const STORE_ID = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const PHONE = ['ios', 'android'];

/** `enable:<ios|android>:<id>` and `disable:<ios|android>`; never `--force`. */
export function platformCommand(kind: 'enable' | 'disable', arg: string | undefined) {
  const [platform, id, ...rest] = arg?.split(':') ?? [];
  if (!platform || !PHONE.includes(platform) || rest.length) return null;
  const spec = (args: string[]): CommandSpec => ({ program: 'ape', args, json: true });
  if (kind === 'disable') return id === undefined ? spec(['disable', platform, '--json']) : null;
  return id && id.length <= 200 && STORE_ID.test(id)
    ? spec(['enable', platform, '--id', id, '--json'])
    : null;
}
