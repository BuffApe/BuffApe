// "Which surface comes first?": the person's answer, kept in `plan/structure.md`'s header line
// (`Surface: desktop` or `Surface: phone`), written to the working copy; Structure's Save commits it.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type FirstSurface,
  structureSurfaceBodySchema,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { SURFACE_FIELD } from '../prototype/comp.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import { personForTurn } from './chat/person.ts';
import { hostT } from './host.ts';
import { en } from './plan-structure.en.ts';
import { es } from './plan-structure.es.ts';
import { parseStructure } from './plan-structure.ts';
import type { UiRoute } from './routes.ts';
import { savePathReason } from './save-paths.ts';
import { withStudioSave } from './save-route.ts';

const FILE = 'plan/structure.md';
const messages = createI18n({ catalogs: [{ en, es }] });
const surfaceT = (key: 'structure.surfaceMissing' | 'structure.surfaceFailed') =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
  );

/** The structure's text with its surface line set: replaced where it is, else after the title. */
export function withSurface(source: string, surface: FirstSurface): string {
  // A byte-order mark stays the file's first character.
  const bom = source.startsWith('﻿') ? '﻿' : '';
  const text = source.slice(bom.length);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r\n|\n/);
  const line = `Surface: ${surface}`;
  const table = lines.findIndex((entry) => entry.startsWith('|'));
  const head = lines.slice(0, table === -1 ? lines.length : table);
  const at = head.findIndex((entry) => SURFACE_FIELD.test(entry));
  if (at !== -1) lines[at] = line;
  else {
    const title = head.findIndex((entry) => entry.startsWith('# '));
    if (title === -1) lines.splice(0, 0, line, '');
    else lines.splice(title + 1, 0, '', line);
  }
  return bom + lines.join(eol);
}

async function writeSurface(root: string, surface: FirstSurface): Promise<string | undefined> {
  const file = join(root, FILE);
  if (!existsSync(file)) return surfaceT('structure.surfaceMissing');
  const reason = savePathReason(root, [FILE]);
  if (reason) return reason;
  const next = withSurface(await readFile(file, 'utf8'), surface);
  try {
    parseStructure(next);
  } catch (error) {
    return error instanceof Error ? error.message : surfaceT('structure.surfaceFailed');
  }
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, next, { flag: 'wx' });
    await rename(temp, file);
  } catch {
    await rm(temp, { force: true });
    return surfaceT('structure.surfaceFailed');
  }
}

/** A person with the build right answers; Structure's Save commits the file as it does the rest. */
export function structureSurfaceRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: workbenchApi.structureSurface,
    right: 'build',
    handle: async (request) => {
      if (!personForTurn(request))
        return { status: 403, body: { error: hostT('ui.host.private') } };
      const body = structureSurfaceBodySchema.safeParse(await request.body());
      if (!body.success)
        return { status: 400, body: { error: surfaceT('structure.surfaceFailed') } };
      try {
        const answer = await withStudioSave(root, () => writeSurface(root, body.data.surface));
        if (typeof answer === 'object') return { status: 409, body: { error: answer.detail } };
        if (answer) return { status: 409, body: { error: answer } };
      } catch (error) {
        if (error instanceof VersionRefusal) return { status: 409, body: { error: error.message } };
        return { status: 500, body: { error: surfaceT('structure.surfaceFailed') } };
      }
      return { status: 202, body: { surface: body.data.surface } };
    },
  };
}
