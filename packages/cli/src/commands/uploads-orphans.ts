// `ape uploads orphans`: the originals in the bucket that no upload row names (a handler rolled
// back after `storeUpload` stored one), listed with their age and size. It never deletes by
// itself: `--remove` deletes exactly the list it prints, after checking each original once more.
// The daily retention only counts them (`@buffcore/modules/uploads`, PRIVACY_SECURITY.md).
import { createI18n } from '@buffcore/i18n';
import {
  findOrphanOriginals,
  looksWrong,
  ORPHAN_AGE_MS,
  removeOrphanOriginals,
} from '@buffcore/modules/uploads';
import type { App } from '@buffcore/server';
import { createStorage, type Storage } from '@buffcore/storage';
import type { Command } from 'commander';
import { openApp } from '../project.ts';
import { en } from './uploads-orphans.en.ts';

const translator = createI18n({
  catalogs: [
    {
      en,
      es: {
        'uploadsOrphans.help':
          'Originales del bucket que ninguna subida nombra (consulta PRIVACY_SECURITY.md)',
        'uploadsOrphans.remove':
          'Elimina exactamente los originales de la lista, tras comprobar cada uno otra vez',
        'uploadsOrphans.none': 'Ningún original de más de {age} carece de fila.',
        'uploadsOrphans.line': '{id}  {age}  {size}',
        'uploadsOrphans.total':
          '{count, plural, one {# original} other {# originales}} sin fila, {size} en total.',
        'uploadsOrphans.wrong':
          'La tabla de subidas no tiene filas pero el bucket guarda {count, plural, one {# original} other {# originales}}: esta base de datos parece equivocada o vacía (revisa DATABASE_URL, o si se cambió a una restauración). No se eliminó nada.',
        'uploadsOrphans.listOnly':
          'No se eliminó nada. Ejecuta de nuevo con --remove para eliminar los originales que cumplan entonces (la lista se vuelve a hacer).',
        'uploadsOrphans.removing':
          'Eliminando {count, plural, one {# original} other {# originales}}.',
        'uploadsOrphans.removed':
          'Se {count, plural, one {eliminó # original} other {eliminaron # originales}}.',
        'uploadsOrphans.hours': '{n} h',
        'uploadsOrphans.days': '{n} d',
      },
    },
  ],
});
const t = (key: string, values?: Record<string, unknown>) =>
  translator.t(new Intl.NumberFormat().resolvedOptions().locale, key, values);

export interface UploadsOrphansDeps {
  open?: () => Promise<App>;
  storage?: (app: App) => Storage;
  now?: () => Date;
  log?: (line: string) => void;
}

const HOUR_MS = 3_600_000;
const age = (ms: number) =>
  ms >= 48 * HOUR_MS
    ? t('uploadsOrphans.days', { n: Math.floor(ms / (24 * HOUR_MS)) })
    : t('uploadsOrphans.hours', { n: Math.floor(ms / HOUR_MS) });
const size = (bytes: number) => `${new Intl.NumberFormat().format(bytes)} B`;

/** `ape uploads orphans [--remove]`. Refuses (exit 1) a database that looks wrong when removing. */
export async function uploadsOrphans(
  options: { remove?: boolean } = {},
  deps: UploadsOrphansDeps = {},
): Promise<void> {
  const log = deps.log ?? console.log;
  const now = (deps.now ?? (() => new Date()))();
  const app = await (deps.open ?? (() => openApp()))();
  try {
    const storage = (deps.storage ?? ((a: App) => createStorage(a.env)))(app);
    const em = app.orm.em.fork();
    const report = await findOrphanOriginals(em, storage, now);
    const wrong = looksWrong(report);
    const why = t('uploadsOrphans.wrong', { count: report.originals });
    if (wrong && options.remove) throw new Error(why);
    if (wrong) log(why);
    if (!report.orphans.length) {
      if (!wrong) log(t('uploadsOrphans.none', { age: age(ORPHAN_AGE_MS) }));
    } else {
      for (const o of report.orphans) {
        log(
          t('uploadsOrphans.line', {
            id: o.id,
            age: age(now.getTime() - o.at.getTime()),
            size: size(o.bytes),
          }),
        );
      }
      const bytes = report.orphans.reduce((sum, o) => sum + o.bytes, 0);
      log(t('uploadsOrphans.total', { count: report.orphans.length, size: size(bytes) }));
    }
    if (!options.remove) {
      if (report.orphans.length && !wrong) log(t('uploadsOrphans.listOnly'));
      return;
    }
    if (!report.orphans.length) return;
    log(t('uploadsOrphans.removing', { count: report.orphans.length }));
    const removed = await removeOrphanOriginals(em, storage, report, now);
    log(t('uploadsOrphans.removed', { count: removed }));
  } finally {
    await app.close();
  }
}

/** `ape uploads orphans [--remove]`. */
export function addUploadsCommand(program: Command): void {
  const uploads = program.command('uploads').description('Private uploads in the bucket');
  uploads
    .command('orphans')
    .description(t('uploadsOrphans.help'))
    .option('--remove', t('uploadsOrphans.remove'))
    .action((options: { remove?: boolean }) => uploadsOrphans(options));
}
