// The comp page's reads: the newest comp snapshot's screens, the references beside them and the
// approval; and each picture by its name (never by a path from the request).
import { extname, join } from 'node:path';
import { frameSizes } from '@buffcore/config';
import { type PrototypeCompReply, workbenchApi } from '@buffcore/contracts/workbench';
import { loadProduct } from '../../project.ts';
import { referencePictures } from '../design/references.ts';
import { type CompSnapshot, compDir, firstSurface, newestComp } from '../prototype/comp.ts';
import { compApproved, readCompApproval } from '../prototype/comp-record.ts';
import { snapshotsDir } from '../prototype/report.ts';
import { type ApprovalContext, authorityFor } from './approval-authority.ts';
import { hostedComp } from './comp-approval.ts';
import { readInside } from './real-file.ts';
import type { ImageType, UiRoute } from './routes.ts';

const MAX = 12;
/** The picture types the page shows, by extension; any other file is never served. */
const TYPES: Readonly<Record<string, ImageType>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};
export const pictureType = (file: string): ImageType | undefined =>
  TYPES[extname(file).toLowerCase()];
const SHOT = /^[0-9a-f]{7,64}\/[^/\\]+\.png$/;

/** A comp screen's light and dark pictures: the product's theme, as the snapshot shot them. */
function screenShots(scene: CompSnapshot['report']['scenes'][number]) {
  const looks = Object.keys(scene.screenshots ?? {});
  const dark = looks.find((look) => look.endsWith('.dark'));
  const light = dark && looks.includes(dark.slice(0, -5)) ? dark.slice(0, -5) : looks[0];
  return { light, dark };
}

async function desktopWidth(root: string) {
  try {
    return frameSizes(await loadProduct(root)).desktop.width;
  } catch {
    return frameSizes().desktop.width;
  }
}

/**
 * The reference files the page may show, in their places: on the person's own computer (the local
 * studio) any listed picture; under a host only those inside the product's folder.
 */
async function shownReferences(root: string, hosted: boolean) {
  return (await referencePictures(root))
    .slice(0, MAX)
    .map(({ file, inside }) =>
      file && (inside || !hosted) && pictureType(file) ? { file, inside } : undefined,
    );
}

export async function compReply(
  root: string,
  hosted = false,
  context?: ApprovalContext,
): Promise<PrototypeCompReply> {
  const surface = firstSurface(root);
  const comp = newestComp(root);
  const record = readCompApproval(root);
  const approval = context
    ? await hostedComp(root, record, comp, context)
    : { approved: compApproved(record, comp), approval: record?.approval ?? null };
  const references = await shownReferences(root, hosted);
  const screens = (comp?.report.scenes ?? []).slice(0, MAX).map((scene, index) => {
    const { light, dark } = screenShots(scene);
    return {
      key: scene.key.slice(0, 100),
      title: String(scene.title ?? scene.key).slice(0, 200),
      ...(light ? { light: `screen-${index}-light` } : {}),
      ...(dark ? { dark: `screen-${index}-dark` } : {}),
    };
  });
  return {
    surface,
    width: surface === 'phone' ? frameSizes().phone.width : await desktopWidth(root),
    screens,
    references: references.map((shown, index) => (shown ? `reference-${index}` : null)),
    ...(comp ? { fingerprint: comp.fingerprint } : {}),
    ...approval,
  };
}

/**
 * The real file a picture name stands for, or undefined: only the comp's own shots and the
 * references, and only a regular file whose real path (links followed) stays where it was listed:
 * a shot inside the comp snapshot folder, a reference inside the product's folder unless the person's
 * own studio lists it outside.
 */
export async function compPicture(
  root: string,
  name: string,
  hosted = false,
): Promise<{ bytes: Buffer; type: ImageType } | undefined> {
  const screen = /^screen-(\d{1,2})-(light|dark)$/.exec(name);
  if (screen) {
    const scene = newestComp(root)?.report.scenes[Number(screen[1])];
    if (!scene) return;
    const look = screenShots(scene)[screen[2] as 'light' | 'dark'];
    const path = look ? scene.screenshots[look] : undefined;
    const folder = compDir(snapshotsDir(root));
    return path && SHOT.test(path) ? picture(join(folder, path), [root, folder]) : undefined;
  }
  const index = /^reference-(\d{1,2})$/.exec(name)?.[1];
  const shown = index === undefined ? undefined : (await shownReferences(root, hosted))[+index];
  if (shown) return picture(shown.file, shown.inside ? [root] : []);
}

/** The bytes read from the opened file, typed by its real name; any other file is never served. */
async function picture(file: string, folders: string[]) {
  const read = await readInside(file, folders);
  const type = read && pictureType(read.real);
  return read && type ? { bytes: read.bytes, type } : undefined;
}

export function prototypeCompRoutes(root: string): UiRoute[] {
  return [
    {
      method: 'GET',
      path: workbenchApi.prototypeComp,
      right: 'read:runs',
      handle: async ({ hosted, identity, approval }) => ({
        status: 200,
        body: await compReply(root, !!hosted, authorityFor({ identity, approval })),
      }),
    },
    {
      method: 'GET',
      path: `${workbenchApi.prototypeComp}/picture/:name`,
      right: 'read:runs',
      handle: async ({ params, hosted }) => {
        const shown = await compPicture(root, params.name ?? '', !!hosted);
        return shown
          ? { status: 200, body: shown.bytes, type: shown.type }
          : { status: 404, body: { error: 'missing' } };
      },
    },
  ];
}
