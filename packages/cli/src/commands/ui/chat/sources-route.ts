// `POST /api/chats/:id/sources`: files a person drops or picks in the planning chat go into
// plan/sources/ (the start page's `POST /api/studio/sources` shares `bringSources`) through the same code as `ape plan sources add` (one implementation, its caps,
// skips and refusals). The composer then sends its words with a `sources` attachment, so the turn
// names the files. The work is synchronous but bounded: the body limit, the caps charged before
// each zip entry is unpacked, and a linear Word reader with its own XML cap.
import {
  type Chat,
  SOURCES_MAX_BYTES,
  SOURCES_MAX_FILES,
  sourcesAnswer,
  sourcesBody,
  sourcesRefusal,
} from '@buffcore/contracts/workbench';
import { addSources } from '../../plan-sources/add.ts';
import { SourcesRefused, t as sourcesT } from '../../plan-sources/messages.ts';
import type { UiAnswer, UiRequest } from '../routes.ts';
import { isPlanning } from './permissions.ts';
import { t } from './prompt.ts';

/** 50 MB of files in base64, with room for 200 paths and the JSON around them. */
export const SOURCES_BODY_LIMIT = 70 * 1024 * 1024 + 256 * 1024;

const refused = (error: string): UiAnswer => ({ status: 400, body: { error } });

export async function uploadSources(
  root: string,
  chat: Chat,
  request: UiRequest,
): Promise<UiAnswer> {
  if (!isPlanning(chat.work)) return { status: 409, body: { error: t('chat.sourcesPlanning') } };
  return bringSources(root, request);
}

/** The body read, checked and brought in: the chat's route and the start page's share it. */
export async function bringSources(root: string, request: UiRequest): Promise<UiAnswer> {
  let raw: unknown;
  try {
    raw = await request.body(SOURCES_BODY_LIMIT);
  } catch (cause) {
    // A body that is not JSON is malformed, not too large.
    if (cause instanceof SyntaxError) return refused(t('chat.invalid'));
    return refused(sourcesT('planSources.tooLarge', { max: SOURCES_MAX_BYTES / 1024 / 1024 }));
  }
  const count = (raw as { files?: unknown })?.files;
  if (Array.isArray(count) && count.length > SOURCES_MAX_FILES)
    return refused(sourcesT('planSources.files', { max: SOURCES_MAX_FILES, count: count.length }));
  const parsed = sourcesBody.safeParse(raw);
  if (!parsed.success) return refused(t('chat.invalid'));
  try {
    const files = parsed.data.files.map(({ path, data }) => ({
      path,
      bytes: Buffer.from(data, 'base64'),
    }));
    return {
      status: 200,
      body: sourcesAnswer.parse(addSources(root, files, parsed.data.cut)),
    };
  } catch (cause) {
    if (cause instanceof SourcesRefused)
      return {
        status: 400,
        body: sourcesRefusal.parse({ error: cause.message, secret: cause.secret }),
      };
    throw cause;
  }
}
