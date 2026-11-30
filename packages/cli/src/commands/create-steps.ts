import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createI18n } from '@buffcore/i18n';
import { en as createEn } from './create.en.ts';
import { es as createEs } from './create.es.ts';
import { en } from './create-steps.en.ts';
import { specFor } from './extension/add-source.ts';
import { generated } from './extension/generate.ts';
import { writeGrants } from './extension/grants.ts';
import { genFile, setDependency, surfacesOf } from './extension/surfaces.ts';

const es = {
  'create.studioAddress': 'estudio en http://127.0.0.1:{port}',
  'create.standaloneFlag': 'crear una extensión con su propio producto base (implica --extension)',
  'create.standaloneExample':
    '--standalone no se puede usar con --example: su producto base compone solo BuffCore y la extensión.',
  'create.standaloneHome':
    'Cuando su pantalla esté aprobada y conectada, apunta apps/app/src/app/index.tsx a la pantalla de la extensión.',
  'create.extensionFlag':
    'añadir un paquete de extensión con el nombre del producto, autorizado y compuesto en él',
  'create.extensionName':
    'La clave de una extensión debe empezar por una letra minúscula y contener solo letras minúsculas y dígitos.',
  'create.extensionMade': 'Extensión {key}: {package} en {path}.',
  'create.extensionExists':
    'El producto de ejemplo de una extensión necesita un buffcore.config.ts nuevo. Usa una carpeta de producto vacía.',
  'create.name': 'Usa un nombre corto en minúsculas: letras, dígitos y guiones.',
  'create.block':
    '--block debe tener dos dígitos entre 10 y 64, p. ej. 44 para los puertos 4400–4499.',
  'create.exists': '{path} ya existe. Elige otro nombre o usa --here dentro de esa carpeta.',
  'create.skills':
    'Las habilidades de los agentes no venían con este @buffcore/cli, así que no se creó nada. Reinstálalo o ejecuta ape create desde el código fuente de BuffCore.',
  'create.made': 'Se creó {name} en {path}: {count} archivos{kept}.',
  'create.kept': ', se conservaron {count} que ya existían ({files})',
  'create.listed':
    'Se añadió la lista de habilidades al AGENTS.md existente (entre dos líneas de marcadores).',
  'create.ports':
    'Puertos: API {api}, administración {admin}, aplicación {app}, estudio {studio}, Postgres {postgres}, Redis {redis}.',
  'create.next': 'Siguiente:',
  'create.referenceFolder':
    'Antes del primer plan, si las notas de la idea o los recorridos están en una carpeta hermana, sustituye {folder} en {snippet} por esa carpeta y combina el fragmento tú mismo con .claude/settings.local.json, ignorado por git, conservando los ajustes existentes. Esto permite a Claude Code leer y cambiar archivos en esa carpeta. El estudio no escribe nada ni concede permisos; tras una lectura rechazada, pulsa Volver a intentar.',
  'create.localSkills': 'Tu producto ya tiene sus habilidades de agentes en .claude/skills.',
  'create.mcp': 'El archivo .mcp.json de tu producto ya ejecuta ape mcp.',
  'create.plugin':
    'En Claude Code, el plugin buffcore añade las habilidades del producto y ape mcp:\n/plugin marketplace add {repository}\n/plugin install {plugin}',
  'create.assistant':
    'Opcional: `pnpm ape enable assistant` activa el asistente de la consola (trae ai y automation; las preguntas necesitan una clave de IA).',
  'create.platformsFlag': 'las plataformas que crear, una lista separada por comas que incluya web',
  'create.jsonFlag': 'una línea JSON; salida 0 creado, 1 rechazado, 2 no se pudo ejecutar',
  'create.passwordStdinFlag': 'leer la contraseña de la entrada estándar sin preguntar',
};
export const createTranslator = createI18n({
  catalogs: [
    { en, es },
    { en: createEn, es: createEs },
  ],
});
const locale = () => new Intl.NumberFormat().resolvedOptions().locale;
export const t = (key: string, values?: Record<string, unknown>) =>
  createTranslator.t(locale(), key, values);

// Set the public BuffCore repository address at the reveal.
const BUFFCORE_REPOSITORY = '';
export const createAgents = { mcp: '.mcp.json', plugin: 'buffcore@buffcore' };

/** Separate shell commands, including a portable source-checkout link with no environment setup. */
export function nextCommands(
  folder: string | null,
  fromCheckout: boolean,
  root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'),
): string[] {
  const commands = folder ? [`cd ${folder}`] : [];
  if (fromCheckout) {
    const path = join(root, 'packages', 'cli', 'bin', 'ape.mjs');
    const sibling = resolve(folder ?? '.', '..', 'BuffCore');
    const linked = resolve(process.env.APE_BUFFCORE_PATH ?? sibling);
    if (linked === root && /^[\w./:\\-]+$/.test(path)) commands.push(`node ${path} link`);
    else {
      // Pin this checkout outside the sibling layout; encoding also protects shell-special paths.
      const bin = pathToFileURL(path).href.replaceAll("'", '%27');
      commands.push(
        `node --input-type=module -e "process.env.APE_BUFFCORE_PATH = decodeURIComponent('${encodeURIComponent(root).replaceAll("'", '%27')}'); process.argv = [process.execPath, '', 'link']; await import('${bin}');"`,
      );
    }
  }
  return [...commands, 'pnpm bootstrap', 'pnpm dev'];
}

export function nextSteps(
  folder: string | null,
  fromCheckout: boolean,
  repository = BUFFCORE_REPOSITORY,
): string {
  // The assistant is a feature like any other (off until enabled): a hint, never a command to run.
  const hint = ['', t('create.assistant')];
  return [
    t('create.next'),
    ...nextCommands(folder, fromCheckout),
    ...hint,
    '',
    t('create.referenceFolder', {
      folder: '../<folder>',
      snippet: JSON.stringify({ permissions: { additionalDirectories: ['../<folder>'] } }),
    }),
    '',
    t('create.mcp'),
    repository
      ? t('create.plugin', { repository, plugin: createAgents.plugin })
      : t('create.localSkills'),
  ].join('\n');
}

/** Keep the approved app home until the extension's own screen is approved and wired. */
export async function wireStandalone(root: string, key: string) {
  const admin = join(root, 'apps', 'admin', 'src', 'main.tsx');
  const prior = await readFile(admin, 'utf8');
  await writeFile(admin, prior.replace('  extensions,', `  extensions,\n  home: '${key}',`));
  const api = join(root, 'apps', 'api', 'src', 'app.ts');
  const composition = await readFile(api, 'utf8');
  await writeFile(
    api,
    composition.replace(
      /\/\*\*[\s\S]*?\*\//,
      '/** BuffCore and the extension, with no product modules. */',
    ),
  );
  const readme = join(root, 'README.md');
  await writeFile(readme, `${await readFile(readme, 'utf8')}\n${t('create.standaloneHome')}\n`);
}

/** The same dependencies, grant and generated imports as `ape add`, before any install. */
export async function wireExtension(root: string, key: string) {
  const surfaces = surfacesOf(root);
  const name = `${key}-extension`;
  const dir = join(root, 'packages', key);
  const grant = { package: name, reads: ['content'], hosts: [] };
  await writeGrants(root, { [key]: grant });
  // A fixed local binding also works for keys that are JavaScript keywords, e.g. `default`.
  const text = generated({ extension: grant }, { extension: dir });
  for (const surface of ['api', 'admin', 'app'] as const) {
    const at = surfaces[surface];
    if (!at) continue;
    await setDependency(at, name, specFor(at, { name, dir, workspace: true }));
    await writeFile(genFile(at), text[surface]);
    if (surface !== 'api') {
      const views = join(at, 'src', 'prototype', 'views.ts');
      const prior = await readFile(views, 'utf8');
      const view = `${key[0]?.toUpperCase()}${key.slice(1)}View`;
      await writeFile(
        views,
        `${prior}export { ${view} as ${view}Extension } from '${name}/${surface}';\n`,
      );
    }
  }
  await extensionScenes(root, key);
}

/** Append the two views to the product's existing scenes, including the optional example's. */
async function extensionScenes(root: string, key: string) {
  const file = join(root, 'prototype', 'scenes.ts');
  const text = await readFile(file, 'utf8');
  const view = `${key[0]?.toUpperCase()}${key.slice(1)}ViewExtension`;
  const scenes = ['admin', 'app'].map(
    (surface) => `    {
      key: '${key}-${surface}',
      title: '${key[0]?.toUpperCase()}${key.slice(1)} · ${surface === 'admin' ? 'console' : 'app'}',
      surface: '${surface}',
      view: '${view}',
      props: { items: [{ id: 'sample', title: '${key}' }] },
    },`,
  );
  await writeFile(file, text.replace('    ...showcase,', `${scenes.join('\n')}\n    ...showcase,`));
}
