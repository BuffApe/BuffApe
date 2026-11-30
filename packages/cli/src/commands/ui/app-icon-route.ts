import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { z } from 'zod';
import { VersionRefusal } from '../prototype/versions.ts';
import { en } from './app-icon.en.ts';
import { es } from './app-icon.es.ts';
import { APP_ICON_PATH, readAppIcon, validateIcon } from './app-icon.ts';
import { personForTurn } from './chat/person.ts';
import { hostT } from './host.ts';
import type { UiRoute } from './routes.ts';
import { savePathReason } from './save-paths.ts';
import { withStudioSave } from './save-route.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
const iconT = (key: keyof typeof en) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
  );

/** A 1 MB PNG as base64 is about 1.4 million characters. */
const BODY_LIMIT = 1_500_000;
const iconBody = z.strictObject({ data: z.string().min(1) });
const refusals = {
  'not-png': 'ui.icon.notPng',
  'wrong-size': 'ui.icon.wrongSize',
  'too-big': 'ui.icon.tooBig',
} as const;
const refuse = (status: number, key: keyof typeof en) => ({
  status,
  body: { ok: false, error: iconT(key) },
});

/** The icon's PNG bytes only when `data` is exactly base64 of them: no stray characters. */
function decoded(input: unknown): Buffer | undefined {
  const parsed = iconBody.safeParse(input);
  if (!parsed.success) return undefined;
  const bytes = Buffer.from(parsed.data.data, 'base64');
  return bytes.toString('base64') === parsed.data.data ? bytes : undefined;
}

/** A folder or file that is a link, or a file with another link, is never written over. */
function linked(root: string): boolean {
  let path = root;
  try {
    for (const part of APP_ICON_PATH.split('/')) {
      path = join(path, part);
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1)) return true;
    }
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    return true;
  }
  return false;
}

/** Written beside the file and renamed over it, so a reader or a crash never sees half a PNG. */
async function writeIcon(root: string, bytes: Buffer) {
  const reason = savePathReason(root, [APP_ICON_PATH]);
  if (reason) throw new VersionRefusal(reason);
  const target = join(root, APP_ICON_PATH);
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, bytes, { flag: 'wx' });
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/**
 * The app icon: a person with the build right sets it, any reader of the studio's facts sees it. */
export function appIconRoutes(root: string): UiRoute[] {
  return [
    {
      method: 'GET',
      path: '/api/brand/icon',
      right: 'read:runs',
      handle: () => {
        const icon = readAppIcon(root);
        return icon
          ? { status: 200, body: icon.bytes }
          : { status: 404, body: { error: iconT('ui.icon.missing') } };
      },
    },
    {
      method: 'POST',
      path: '/api/brand/icon',
      right: 'build',
      handle: async (request) => {
        const person = personForTurn(request);
        if (!person) return { status: 403, body: { error: hostT('ui.host.private') } };
        let bytes: Buffer | undefined;
        try {
          bytes = decoded(await request.body(BODY_LIMIT));
        } catch (error) {
          const big = error instanceof Error && error.message === 'too large';
          return big ? refuse(413, 'ui.icon.tooBig') : refuse(400, 'ui.icon.notPng');
        }
        if (!bytes) return refuse(400, 'ui.icon.notPng');
        const check = validateIcon(bytes);
        if (!check.ok) return refuse(400, refusals[check.reason]);
        if (linked(root)) return refuse(409, 'ui.icon.failed');
        // The working copy only: the hosted `save` question is asked once, at Brand's Save.
        try {
          const busy = await withStudioSave(root, async () => {
            await writeIcon(root, bytes);
            return true as const;
          });
          if (busy !== true) return { status: 409, body: { ok: false, error: busy.detail } };
        } catch (error) {
          if (error instanceof VersionRefusal)
            return { status: 409, body: { ok: false, error: error.message } };
          return refuse(500, 'ui.icon.failed');
        }
        return { status: 202, body: { ok: true } };
      },
    },
  ];
}
