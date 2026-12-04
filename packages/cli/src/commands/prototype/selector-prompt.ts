// What the selector's turns are asked (S3c). Both turns get the same input; the second also gets the
// first answer's picks without their reasons, and may only add. The agent reads; it writes nothing.
import { fenceData } from './fence.ts';
import type { SelectorMiss } from './selector-misses.ts';

export interface SelectorInput {
  /** The commit of the report the floor compared with; absent when there is none. */
  base?: string;
  /** `git diff` since that commit (stat and patch, bounded). */
  diff: string;
  scenes: readonly { key: string; surface: string; view: string }[];
  /** The looks every scene is drawn in, `<theme>.<mode>.<locale>`. */
  floor: readonly string[];
  /** Every look a pick may name. */
  looks: readonly string[];
  /** Recent looks a full run found a problem in that the selector had not drawn. */
  misses: readonly SelectorMiss[];
}

const SHAPE =
  '{"picks":[{"scene":"<scene key>","look":"<theme>.<mode>.<locale>","reason":"<one line>"}]}';

/** The prompt of one selector turn; `first` holds the first turn's picks (the second turn only). */
export function selectorPrompt(
  input: SelectorInput,
  first?: readonly { scene: string; look?: string }[],
): string {
  return [
    'You choose extra screenshots for a prototype snapshot. Read the repository as you need; change nothing.',
    'Every scene that changed is drawn in the floor looks below. Name the scenes and looks the change could',
    'break that the floor does not draw: a scene to draw again in the floor (omit "look"), or one look from the',
    'list of possible looks for a scene. You can only add; the floor always stays. Name nothing you cannot',
    'justify in one line. An empty list is a good answer when the floor is enough.',
    `Answer with JSON only, exactly this shape, at most 40 picks: ${SHAPE}`,
    ...(first
      ? [
          'Another reviewer already picked the following; it stays. Add only what it missed, or answer {"picks":[]}.',
          JSON.stringify(first),
        ]
      : []),
    `Floor looks: ${JSON.stringify(input.floor)}`,
    `Possible looks: ${JSON.stringify(input.looks)}`,
    `Scenes (key, surface, view it imports): ${JSON.stringify(input.scenes.map((s) => [s.key, s.surface, s.view]))}`,
    ...(input.misses.length
      ? [
          'Earlier misses (a full run found a problem in a look the selector had not drawn):',
          JSON.stringify(input.misses),
        ]
      : []),
    input.base ? `Changes since ${input.base}:` : 'No earlier report: the changes are unknown.',
    fenceData('diff', input.diff),
  ].join('\n');
}
