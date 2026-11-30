import type { Scene } from '@buffcore/config';
import { viewSources } from '../design/reach.ts';
import { mainCommit } from '../main-ref.ts';
import { hostGit } from '../safe-git.ts';

/**
 * The keys of the scenes the change's own branch touches: a scene whose view's files (the files it
 * imports, as `design/reach.ts` follows them) are among the files changed on this branch since it
 * left main. Undefined when that cannot be told (no Git, no main, a detached head).
 */
export async function ownSceneKeys(
  root: string,
  scenes: readonly Scene[],
): Promise<ReadonlySet<string> | undefined> {
  try {
    const git = (cwd: string, args: string[]) => hostGit(cwd, args);
    await git(root, ['symbolic-ref', '--quiet', 'HEAD']);
    const main = await mainCommit(root, git);
    const names = await git(root, ['diff', '--name-only', '--relative', '-z', `${main}...HEAD`]);
    const changed = new Set(names.split('\0').filter(Boolean));
    if (!changed.size) return new Set();
    const views = await viewSources(root);
    return new Set(
      scenes
        .filter((scene) => {
          const files =
            typeof scene.view === 'string' ? views[scene.surface]?.get(scene.view) : undefined;
          return files !== undefined && [...files.keys()].some((file) => changed.has(file));
        })
        .map((scene) => scene.key),
    );
  } catch {
    return undefined;
  }
}

/** The scenes with the change's own first and the others after them, each in the order it had. */
export function ownFirst<T extends { key: string }>(
  scenes: readonly T[],
  own: ReadonlySet<string> | undefined,
): readonly T[] {
  if (!own?.size) return scenes;
  return [
    ...scenes.filter((scene) => own.has(scene.key)),
    ...scenes.filter((scene) => !own.has(scene.key)),
  ];
}
