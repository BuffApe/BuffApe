import { stepOwnsFile } from '@buffcore/contracts/workbench';
import { claudeDenied, claudeRules } from './chat/permissions.ts';
import type { SaveBody } from './save-body.ts';

export { stepSaveFiles as stepFiles } from '@buffcore/contracts/workbench';

/**
 * What a step's save takes by default. A planning step (brief, plan, journeys, structure) takes every
 * changed planning file: one chat writes across steps, and files no single step owns (a friction
 * log, drafted requests, brought sources, an earlier step's later edit) must not be left behind.
 * Planning's edit boundary still excludes denied paths. Other steps take their own artifacts.
 */
export function stepOwns(step: SaveBody['step'], file: string): boolean {
  if (['brief', 'plan', 'journeys', 'structure'].includes(step)) return planningOwns(file);
  return stepOwnsFile(step, file);
}

/** The planning turn's actual Edit rules are the source of its ownership boundary. */
export function planningOwns(file: string): boolean {
  return (
    claudeRules('planning').some((rule) => editMatches(rule, file)) &&
    !claudeDenied('planning').some((rule) => editMatches(rule, file))
  );
}

/** A double-star directory glob may also match no intervening directory. */
function editMatches(rule: string, file: string): boolean {
  const pattern = /^Edit\((.+)\)$/.exec(rule)?.[1]?.replace(/^\/\//, '');
  if (!pattern) return false;
  const source = pattern
    .split(/(\*\*\/|\*\*|\*)/)
    .map((part) => {
      if (part === '**/') return '(?:.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  return new RegExp(`^${source}$`, 'i').test(file);
}
