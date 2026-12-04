// The critique's P0s hold a version back (`ape-critique`): `ape prototype version` refuses while
// `design/critique.md` marks an open one, read as the Autopilot approver reads it (`hasP0`): the
// report's Fix list writes `- **P0** <what>`; a fixed one is struck through,
// `- ~~**P0** <what>~~ <how>`, which neither reads as open. With no critique on file the version is
// recorded, and the command says so.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CRITIQUE_FILE } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { hasP0 } from './ai-approval.ts';
import { locale } from './messages.ts';

const en = {
  'critique.openP0':
    'The critique on file ({file}) lists an open P0, so the version is not recorded: {p0s}. Fix it, take the snapshot again, then strike the line through in the critique (- ~~**P0** …~~ and how it was fixed).',
  'critique.none':
    'No critique on file ({file}): the version is recorded without one. A fresh agent reviews it with the ape-critique skill before a person approves.',
};
const es: typeof en = {
  'critique.openP0':
    'La crítica guardada ({file}) tiene un P0 abierto, así que la versión no se registra: {p0s}. Corrígelo, vuelve a tomar la captura y tacha la línea en la crítica (- ~~**P0** …~~ y cómo se corrigió).',
  'critique.none':
    'No hay crítica guardada ({file}): la versión se registra sin ella. Un agente nuevo la revisa con la skill ape-critique antes de que una persona apruebe.',
};
const translator = createI18n({ catalogs: [{ en, es }] });
export const critiqueText = (key: keyof typeof en) => (values: Record<string, unknown>) =>
  translator.t(locale(), key, values);

/** The lines of a critique that mark an open P0, by the Autopilot approver's own reading (`hasP0`). */
export const openP0s = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .filter((line) => hasP0(line))
    .map((line) => line.trim());

/** The critique on file's open P0s, or undefined when there is no critique. */
export function critiqueP0s(root: string): string[] | undefined {
  try {
    return openP0s(readFileSync(join(root, CRITIQUE_FILE), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** The refusal's words when the critique on file lists an open P0, else undefined. */
export function openP0Refusal(root: string): string | undefined {
  const p0s = critiqueP0s(root);
  if (!p0s?.length) return undefined;
  return critiqueText('critique.openP0')({ file: CRITIQUE_FILE, p0s: p0s.join('; ') });
}

/** The note for a version recorded with no critique on file, else undefined. */
export const noCritique = (root: string) =>
  critiqueP0s(root) === undefined
    ? critiqueText('critique.none')({ file: CRITIQUE_FILE })
    : undefined;
