// The platforms list in buffcore.config.ts, and the words of `ape enable|disable ios|android`.
// Light on purpose: `ape create` uses it without loading the product.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PLATFORMS, type Platform } from '@buffcore/config';
import { createI18n } from '@buffcore/i18n';
import { CreateRefused } from './create-block.ts';
import { en } from './platforms.en.ts';

const es: typeof en = {
  'platforms.unknown': 'Plataforma desconocida "{name}". Plataformas: web, ios, android.',
  'platforms.webCreate':
    '--platforms debe incluir "web": la consola y la aplicación web la necesitan. Ejemplo: --platforms web,ios',
  'platforms.webFixed': '"web" siempre está activa y no se puede activar ni desactivar.',
  'platforms.noList': 'No hay lista de plataformas en buffcore.config.ts.',
  'platforms.noKey': 'No hay "{key}" que definir en {file}.',
  'platforms.needId': '{platform} necesita su ID de tienda: pasa --id <dominio.inverso.id>',
  'platforms.badId':
    '"{id}" no es un ID de tienda: usa palabras de dominio inverso como com.acme.shop.',
  'platforms.placeholder':
    '"{id}" es el marcador: elige tu propio ID, como com.acme.shop. Un ID de tienda no puede cambiar tras la primera publicación.',
  'platforms.locked':
    'El ID de {platform} ya es {current}: un ID de tienda no puede cambiar tras la primera publicación. Pasa --force solo antes de ella.',
  'platforms.ask': 'ID de tienda de {platform} (dominio inverso, como com.acme.shop): ',
  'platforms.on': 'Se activó {platform}{id}.',
  'platforms.already': '{platform} ya está activa{id}.',
  'platforms.off': 'Se desactivó {platform}. Su código y su ID de tienda en app.json se quedan.',
  'platforms.alreadyOff': '{platform} ya está desactivada.',
  'platforms.idIs': ' con ID {id}',
  'platforms.idFlag': 'ios o android: el ID de tienda, p. ej. com.acme.shop',
  'platforms.forceFlag': 'ios o android: reemplazar un ID de tienda que no sea el marcador',
  'platforms.jsonFlag': 'ios o android: un resultado JSON; salida 0 hecho, 2 rechazado',
};

// Developer tools speak English for now (LOCALIZATION.md); the Spanish catalog is ready.
export const t = createI18n({ catalogs: [{ en, es }] }).forLocale('en');

export const inOrder = (list: Iterable<string>) => {
  const names = new Set(list);
  return PLATFORMS.filter((platform) => names.has(platform));
};
export const isPlatform = (name: string): name is Platform =>
  (PLATFORMS as readonly string[]).includes(name);

/** `--platforms web,ios` for create: known names, with `web`, in the order web, ios, android. */
export function parsePlatforms(list: string): Platform[] {
  const names = list.split(',').map((name) => name.trim());
  for (const name of names)
    if (!isPlatform(name)) throw new CreateRefused(t('platforms.unknown', { name }));
  if (!names.includes('web')) throw new CreateRefused(t('platforms.webCreate'));
  return inOrder(names);
}

const LIST = /platforms\s*:\s*\[([^\]]*)\]/;

// The list in the config's text, found where code is: not inside a line or block comment.
function findList(text: string) {
  const code = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\r\n]/g, ' '));
  const found = LIST.exec(code);
  return found
    ? { start: found.index, end: found.index + found[0].length, inner: found[1] ?? '' }
    : null;
}

export const hasList = (text: string) => findList(text) !== null;

/** The text with its list replaced; a list on several lines stays on several lines. */
function replaceList(text: string, list: readonly Platform[]): string {
  const found = findList(text);
  if (!found) throw new Error(t('platforms.noList'));
  const names = list.map((platform) => `'${platform}'`);
  const spread = found.inner.match(/^[\s\S]*?\n([ \t]*)\S[\s\S]*\n([ \t]*)$/);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const body = spread
    ? `${eol}${names.map((name) => `${spread[1]}${name},`).join(eol)}${eol}${spread[2]}`
    : names.join(', ');
  return `${text.slice(0, found.start)}platforms: [${body}]${text.slice(found.end)}`;
}

/** The platforms buffcore.config.ts lists now, read from the file (never a cached import). */
export async function listedPlatforms(root: string): Promise<Platform[]> {
  const found = findList(await readFile(join(root, 'buffcore.config.ts'), 'utf8'));
  if (!found) throw new Error(t('platforms.noList'));
  return inOrder(found.inner.match(/\w+/g) ?? []);
}

/** The list written into buffcore.config.ts as it is, unchecked (create has no node_modules yet). */
export async function setPlatformsText(root: string, list: readonly Platform[]): Promise<void> {
  const file = join(root, 'buffcore.config.ts');
  await writeFile(file, replaceList(await readFile(file, 'utf8'), list));
}
