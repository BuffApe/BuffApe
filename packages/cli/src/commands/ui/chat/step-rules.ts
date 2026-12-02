import { readFileSync } from 'node:fs';
import type { Chat } from '@buffcore/contracts/workbench';
import { isObject, localSettingsFile, updateLocalSettings } from './local-settings.ts';

/**
 * "Always allow in this step": exact commands a person allowed for one kind of work, kept in the
 * product's `.claude/settings.local.json` under `apeStepAllow`, beside Allow this folder. Claude
 * Code keeps an unknown key and ignores it (the spike proved it); the studio adds a step's rules to
 * that step's `--allowedTools` only, so they never reach another step.
 */
export const STEP_KEY = 'apeStepAllow';

/**
 * One exact shell command a rule can name and a Windows launch can quote. `*` is Claude Code's
 * wildcard (`Bash(node *)`, and `:*` for any arguments), so a kept rule never holds one: it would
 * allow more than the person saw.
 */
const RULE = /^(?:Bash|PowerShell)\([^%!"\r\n()*]{1,300}\)$/;
export const storableRule = (rule: string) => RULE.test(rule);

/** The step's kept rules, read for a launch; anything unreadable or malformed is left out. */
export function stepRules(product: string, work: Chat['work']): string[] {
  try {
    const settings: unknown = JSON.parse(readFileSync(localSettingsFile(product), 'utf8'));
    const steps = isObject(settings) ? settings[STEP_KEY] : undefined;
    const list = isObject(steps) ? steps[work] : undefined;
    return Array.isArray(list)
      ? list.filter((rule): rule is string => typeof rule === 'string' && storableRule(rule))
      : [];
  } catch {
    return [];
  }
}

/** Adds the rules to the step's list: never twice, every other setting kept, written whole. */
export function keepStepRules(
  product: string,
  work: Chat['work'],
  rules: readonly string[],
): Promise<boolean> {
  if (!rules.length || !rules.every(storableRule)) return Promise.reject(new Error('rule'));
  return updateLocalSettings(product, (settings) => {
    const steps = settings[STEP_KEY] ?? {};
    if (!isObject(steps)) throw new Error('settings');
    const list = steps[work] ?? [];
    if (!Array.isArray(list)) throw new Error('settings');
    const added = rules.filter((rule) => !list.includes(rule));
    if (!added.length) return undefined;
    return { ...settings, [STEP_KEY]: { ...steps, [work]: [...list, ...added] } };
  });
}
