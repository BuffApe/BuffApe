import type { IncomingMessage } from 'node:http';
import type { CoreEnv } from '@buffcore/config';
import { defaultMergeTools, locked } from '../../change-merge.ts';
import { generateTurnSql } from '../../migrate-create-database.ts';
import {
  MigrationCreateError,
  migrationLocale,
  migrationT,
} from '../../migrate-create-messages.ts';
import {
  type MigrationRequest,
  migrationLocaleSchema,
  migrationName,
  migrationRequest,
} from '../../migrate-create-protocol.ts';
import { allowedToken } from '../guard.ts';
import { bodyOf, type UiAnswer } from '../routes.ts';
import { newLaunchId } from './launch-ids.ts';
import { writeTurnMigration } from './migration-file.ts';
import { migrationFolder, migrationWorktree } from './migration-worktree.ts';

type Locale = ReturnType<typeof migrationLocale>;
type Key = Parameters<typeof migrationT>[0];
interface Launch {
  change: string;
  worktree: string;
  active: () => boolean;
}

function answer(locale: Locale, status: number, key: Key, file?: string): UiAnswer {
  return {
    status,
    body: {
      files: file ? [file] : [],
      sentence: migrationT(key, file ? { file } : undefined, locale),
    },
  };
}

/** A launch grants only migration creation, and only for the registered worktree it owns. */
export class TurnMigrations {
  private readonly launches = new Map<string, Launch>();
  private readonly writes = new Set<Promise<unknown>>();
  private readonly root: string;
  private readonly env: Pick<CoreEnv, 'APE_ENV' | 'DATABASE_URL'>;
  private readonly locale: Locale;
  private port?: number;

  constructor(
    root: string,
    env: Pick<CoreEnv, 'APE_ENV' | 'DATABASE_URL'>,
    locale: Locale = migrationLocale(),
  ) {
    this.root = root;
    this.env = env;
    this.locale = locale;
  }

  listen(port: number): void {
    this.port = port;
  }

  launch(change: string, worktree: string, active: () => boolean) {
    if (!this.port) return;
    const token = newLaunchId();
    this.launches.set(token, { change, worktree, active });
    const mode = this.env.APE_ENV === 'test' ? 'test' : 'development';
    return { proof: `${this.port}.${token}.${mode}`, close: () => this.launches.delete(token) };
  }

  async idle(): Promise<void> {
    await Promise.allSettled(this.writes);
  }

  async request(req: IncomingMessage, shutdown: AbortSignal): Promise<UiAnswer> {
    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const launch = this.launches.get(token);
    const active = () =>
      !!launch && launch.active() && this.launches.has(token) && !shutdown.aborted;
    if (
      req.method !== 'POST' ||
      req.socket.remoteAddress !== '127.0.0.1' ||
      req.headers.origin !== undefined ||
      !allowedToken(req.headers.authorization, `Bearer ${token}`) ||
      !launch ||
      !active()
    )
      return answer(this.locale, 403, 'migration.create.turn');

    const body = await bodyOf(req, 4 * 1024 * 1024).catch(() => undefined);
    const values = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const locale = migrationLocaleSchema.safeParse(values.locale).data ?? this.locale;
    if (values.name !== undefined && !migrationName.safeParse(values.name).success)
      return answer(locale, 400, 'migration.create.name');
    const input = migrationRequest.safeParse(body);
    if (!input.success) return answer(locale, 400, 'migration.create.request');
    if (this.env.APE_ENV !== 'development' && this.env.APE_ENV !== 'test')
      return answer(locale, 403, 'migration.create.development');
    if (!active()) return answer(locale, 403, 'migration.create.turn');

    const write = locked(this.root, launch.change, defaultMergeTools, () =>
      this.create(launch, input.data, active, shutdown),
    );
    this.writes.add(write);
    try {
      const result = await write;
      return 'status' in result && 'body' in result
        ? result
        : answer(locale, 409, 'migration.create.busy');
    } catch (error) {
      const key = error instanceof MigrationCreateError ? error.key : 'migration.create.failed';
      return answer(locale, key === 'migration.create.worktree' ? 403 : 503, key);
    } finally {
      this.writes.delete(write);
    }
  }

  private async create(
    launch: Launch,
    input: MigrationRequest,
    active: () => boolean,
    signal: AbortSignal,
  ): Promise<UiAnswer> {
    const { locale } = input;
    if (!active()) return answer(locale, 403, 'migration.create.turn');
    const checkout = await migrationWorktree(this.root, launch.change, launch.worktree, input.root);
    if (!checkout) return answer(locale, 403, 'migration.create.worktree');
    const parts = await migrationFolder(checkout, input.dir);
    const sql = await generateTurnSql(
      this.env.DATABASE_URL,
      input.module,
      input.migrations,
      input.target,
      signal,
    );
    if (!(await migrationWorktree(this.root, launch.change, launch.worktree, input.root)))
      return answer(locale, 403, 'migration.create.worktree');
    if (!active()) return answer(locale, 403, 'migration.create.turn');
    if (!sql.up.trim()) return answer(locale, 200, 'migration.create.unchanged');
    const file = await writeTurnMigration({ checkout, parts, name: input.name, sql }, signal);
    return answer(locale, 200, 'migration.create.wrote', file);
  }
}
