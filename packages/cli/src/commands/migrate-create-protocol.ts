import type { MigrationSchema } from '@buffcore/db';
import { z } from 'zod';

export const migrationTurnEnv = 'APE_MIGRATION_TURN';
export const migrationRoute = '/api/turn/migrate-create';
export const turnProof = /^([1-9][0-9]{0,4})\.(ape-[a-f0-9]{32})\.(development|test)$/;
export const migrationLocaleSchema = z.enum(['en', 'es']);
export const migrationName = z
  .string()
  .max(200)
  .refine((name) => /[a-z0-9]/i.test(name) && !/[/\\\p{Cc}<>:"|?*;&$%`]/u.test(name));
export const migrationModule = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/);

// The ORM's schema data is JSON. The outer shape is closed and carries no executable values.
const targetSchema = z
  .strictObject({
    names: z.array(z.string()),
    wildcard: z.array(z.string()),
    namespaces: z.array(z.string()),
    tables: z.array(z.record(z.string(), z.json())),
    enums: z.record(z.string(), z.json()),
    views: z.array(z.record(z.string(), z.json())),
  })
  .transform((data) => data as unknown as MigrationSchema);

export const migrationRequest = z.strictObject({
  module: migrationModule,
  name: migrationName,
  root: z.string().min(1).max(4096),
  dir: z.string().min(1).max(4096),
  locale: migrationLocaleSchema,
  migrations: z.array(z.strictObject({ name: z.string(), up: z.string(), down: z.string() })),
  target: targetSchema,
});

export const migrationAnswer = z.strictObject({
  files: z.array(z.string()).max(1),
  sentence: z.string(),
});
export type MigrationRequest = z.output<typeof migrationRequest>;
