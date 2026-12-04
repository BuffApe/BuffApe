// The selector's answer (S3c): a fixed JSON shape, read at this edge with Zod, and the union of
// both turns' picks with the floor. A pick only adds: a scene to draw again in the floor, or a look
// beyond the floor for one scene. Anything outside the scene list or the matrix is dropped and noted.
import { z } from 'zod';

/** One turn's answer: at most 40 picks, each with a one-line reason. */
export const SelectorAnswer = z
  .object({
    picks: z
      .array(
        z
          .object({
            scene: z.string().min(1).max(100),
            /** `<theme>.<mode>.<locale>`, one of the matrix's looks; absent: the scene in the floor. */
            look: z.string().min(1).max(140).optional(),
            reason: z.string().trim().min(1).max(200),
          })
          .strict(),
      )
      .max(40),
  })
  .strict();
export type SelectorAnswer = z.infer<typeof SelectorAnswer>;

export type SelectorTurnNumber = 1 | 2;
export interface SelectorPick {
  scene: string;
  look?: string;
  reason: string;
  turn: SelectorTurnNumber;
}
/** Why a pick was dropped: an unknown scene or look, a look the floor draws already, a repeat. */
export type DropReason = 'scene' | 'look' | 'floor' | 'repeat';
export interface SelectorDrop {
  scene: string;
  look?: string;
  turn: SelectorTurnNumber;
  why: DropReason;
}

/** The answer in a turn's final text (bare, or in a fenced block), or undefined when out of shape. */
export function parseAnswer(text: string | undefined): SelectorAnswer | undefined {
  if (!text) return;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return;
  try {
    const parsed = SelectorAnswer.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return;
  }
}

/** The scenes and looks a run may add: every scene's key, the matrix's looks and the floor's. */
export interface SelectorBounds {
  scenes: ReadonlySet<string>;
  looks: ReadonlySet<string>;
  floor: ReadonlySet<string>;
}

/** Both turns' picks, kept in order; the second turn's repeats of the first are dropped. */
export function unionPicks(
  answers: readonly (SelectorAnswer | undefined)[],
  bounds: SelectorBounds,
): { picks: SelectorPick[]; dropped: SelectorDrop[] } {
  const picks: SelectorPick[] = [];
  const dropped: SelectorDrop[] = [];
  const seen = new Set<string>();
  answers.forEach((answer, index) => {
    const turn = (index + 1) as SelectorTurnNumber;
    for (const { scene, look, reason } of answer?.picks ?? []) {
      const where = { scene, ...(look ? { look } : {}), turn };
      const key = JSON.stringify([scene, look ?? null]);
      const why: DropReason | undefined = !bounds.scenes.has(scene)
        ? 'scene'
        : look !== undefined && !bounds.looks.has(look)
          ? 'look'
          : look !== undefined && bounds.floor.has(look)
            ? 'floor'
            : seen.has(key)
              ? 'repeat'
              : undefined;
      if (why) dropped.push({ ...where, why });
      else {
        seen.add(key);
        picks.push({ ...where, reason });
      }
    }
  });
  return { picks, dropped };
}

/** What the run draws beyond the floor: scenes drawn again, and each scene's added looks. */
export function extrasOf(picks: readonly SelectorPick[]) {
  const scenes = new Set(picks.map((pick) => pick.scene));
  const looks = new Map<string, Set<string>>();
  for (const { scene, look } of picks)
    if (look) looks.set(scene, (looks.get(scene) ?? new Set()).add(look));
  return { scenes, looks };
}
