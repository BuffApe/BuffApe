import { allowFolderAnswer, allowFolderBody, chatIdSchema } from '@buffcore/contracts/workbench';
import type { UiAnswer, UiRoute } from '../routes.ts';
import { AllowRefusal, addAdditionalDirectory, allowableFolder } from './allow-folder.ts';
import { t } from './prompt.ts';
import { message } from './store.ts';
import { lineText } from './stream-text.ts';
import type { ChatEngine } from './turn.ts';

const refused = (status: number, text: string): UiAnswer => ({ status, body: { error: text } });

/**
 * A person's "Allow this folder": the folder is the one the chat's own permission notice names,
 * never one the request sends. Only the studio page reaches it (its token or the host's sign-in,
 * Origin, the settings right); no MCP tool or agent command calls it. The chat records who allowed
 * what, the studio's audit line for a settings change outside git.
 */
export function allowFolderRoute(engine: ChatEngine): UiRoute {
  return {
    method: 'POST',
    path: '/api/chats/:id/allow-folder',
    right: 'settings',
    origin: true,
    handle: async (request) => {
      const id = request.params.id as string;
      if (!chatIdSchema.safeParse(id).success) return refused(400, t('chat.invalid'));
      const body = allowFolderBody.safeParse(await request.body().catch(() => undefined));
      if (!body.success) return refused(400, t('chat.invalid'));
      const chat = engine.get(id);
      if (!chat) return refused(404, t('chat.missing'));
      const notice = chat.messages[body.data.at];
      const permission = notice?.from === 'system' ? notice.permission : undefined;
      if (permission?.setting !== 'permissions.additionalDirectories')
        return refused(409, lineText('chat.allow.none'));
      try {
        const folder = await allowableFolder(engine.root, permission.path);
        const added = await addAdditionalDirectory(engine.root, folder);
        if (!permission.allowed) {
          permission.allowed = true;
          const by = request.identity?.viewer.name;
          const line = message(
            chat,
            'system',
            lineText('chat.lines.allowed', { by: by ?? '', path: folder }),
          );
          if (by) line.by = by;
          engine.store.saveRetry(chat);
        }
        return {
          status: added ? 201 : 200,
          body: allowFolderAnswer.parse({ ok: true, path: folder }),
        };
      } catch (error) {
        if (error instanceof AllowRefusal) return refused(409, lineText(`chat.allow.${error.why}`));
        return refused(500, t('chat.server'));
      }
    },
  };
}
