import type { Chat, PrototypeScenesReply } from '@buffcore/contracts/workbench';
import { viewSources } from '../../design/reach.ts';
import { prototypeSceneReader } from '../prototype-scenes-read.ts';

export type TurnScene = NonNullable<NonNullable<Chat['messages'][number]['end']>['scenes']>[number];
export const SCENE_LINKS = 8;

interface Readers {
  scenes: (root: string) => Promise<PrototypeScenesReply>;
  views: typeof viewSources;
}
const readers: Readers = { scenes: (root) => prototypeSceneReader(root)(), views: viewSources };

/** The files a turn wrote, as its own edit and write calls name them (paths from the product). */
export function writtenFiles(chat: Chat, firstMessage: number): ReadonlySet<string> {
  return new Set(
    chat.messages
      .slice(firstMessage)
      .flatMap((m) =>
        m.tool && !m.tool.refused && ['edit', 'write'].includes(m.tool.verb) ? m.tool.targets : [],
      )
      .map((path) => path.replace(/\\/g, '/').replace(/^\.\//, '')),
  );
}

/** Only a Prototype turn that wrote files can change scenes; any other turn ends without a wait. */
export function mayChangeScenes(chat: Chat, firstMessage: number): boolean {
  return (
    chat.work === 'design' &&
    chat.title === 'prototype' &&
    writtenFiles(chat, firstMessage).size > 0
  );
}

/**
 * The prototype scenes a Prototype turn changed: each scene whose named view reaches a file the
 * turn wrote (the files it imports, as `design/reach.ts` follows them, like `own-scenes.ts`). The
 * reply links to them in the preview. Anything unreadable gives no links, never an error.
 */
export async function turnScenes(
  root: string,
  chat: Chat,
  firstMessage: number,
  read: Readers = readers,
): Promise<TurnScene[]> {
  if (!mayChangeScenes(chat, firstMessage)) return [];
  try {
    const written = writtenFiles(chat, firstMessage);
    const reply = await read.scenes(root);
    if (!reply.ok) return [];
    const views = await read.views(root);
    return reply.scenes
      .filter((scene) => {
        const files = scene.view ? views[scene.surface]?.get(scene.view) : undefined;
        return !!files && [...files.keys()].some((file) => written.has(file));
      })
      .filter((scene) => scene.key.length <= 100)
      .slice(0, SCENE_LINKS)
      .map(({ key, title }) => ({ key, title: title.slice(0, 200) }));
  } catch {
    return [];
  }
}
