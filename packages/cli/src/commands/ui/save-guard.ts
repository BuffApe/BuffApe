import { GitBusy } from '../git-safety.ts';
import { MAIN_REF } from '../main-ref.ts';
import { autoT } from './autopilot-person.ts';
import { ChatStore } from './chat/store.ts';
import { writesInChange } from './chat/worktree.ts';
import type { Git } from './save-git.ts';
import { t } from './save-messages.ts';

export interface AutomaticSave {
  chat: string;
  allowed: () => boolean;
}

export function absentRef(error: unknown): string {
  // A held call (an agent's turn changed git's settings) says nothing about the ref.
  if (error instanceof GitBusy || (error as NodeJS.ErrnoException).code === 'ETIMEDOUT')
    throw error;
  return '';
}

export async function guard(
  root: string,
  git: Git,
  automatic?: AutomaticSave,
  approval = false,
  target?: { ref: string; change: string },
): Promise<string | undefined> {
  if (automatic && !automatic.allowed()) return autoT('auto.failed');
  if (
    !approval &&
    new ChatStore(root)
      .all()
      .some(
        (chat) =>
          chat.id !== automatic?.chat &&
          chat.state === 'running' &&
          (target ? chat.change === target.change && writesInChange(chat) : !chat.change),
      )
  )
    return t('ui.save.running');
  const ref = (
    await git(['symbolic-ref', '--quiet', '--no-recurse', 'HEAD']).catch(absentRef)
  ).trim();
  if (ref !== (target?.ref ?? MAIN_REF)) return t(target ? 'ui.save.exact' : 'ui.save.main');
  if (target) {
    // A direct ref cannot redirect a save to another branch.
    const direct = await git(['symbolic-ref', '--quiet', '--no-recurse', ref]).then(
      () => false,
      (error: { code?: number }) => error.code === 1,
    );
    if (!direct) return t('ui.save.exact');
  }
}
