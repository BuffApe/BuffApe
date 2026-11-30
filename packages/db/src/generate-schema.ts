import { type Column, DatabaseSchema, type MikroORM, Type, types } from '@mikro-orm/postgresql';
import { createOrm, type OrmOptions, ownSql, tableNames } from './orm.ts';

const typeNames = new Map(Object.entries(types).map(([key, type]) => [type, key]));

function tableData(table: ReturnType<DatabaseSchema['getTables']>[number]) {
  return {
    name: table.name,
    schema: table.schema,
    comment: table.comment,
    collation: table.collation,
    partitioning: table.getPartitioning(),
    columns: table.getColumns().map(({ mappedType, ...column }) => ({
      ...column,
      typeKey: typeNames.get(mappedType.constructor as (typeof types)[keyof typeof types]),
    })),
    indexes: table.getIndexes(),
    checks: table.getChecks(),
    foreignKeys: table.getForeignKeys(),
    triggers: table.getTriggers(),
    policies: table.getPolicies(),
    rlsEnabled: table.rlsEnabled,
    rlsForced: table.rlsForced,
  };
}

/** The turn sends schema data. Studio never imports the change's executable composition. */
export async function describeMigrationSchema(entities: OrmOptions['entities']) {
  const orm = await createOrm({ url: 'postgres://localhost/unused', entities, connect: false });
  try {
    const schema = orm.schema.getTargetSchema();
    return {
      names: tableNames(orm),
      wildcard: [...orm.getMetadata().getAll().values()]
        .filter((meta) => meta.schema === '*')
        .map((meta) => meta.tableName),
      namespaces: schema.getNamespaces(),
      tables: schema.getTables().map(tableData),
      enums: schema.getNativeEnums(),
      views: schema.getViews(),
    };
  } finally {
    await orm.close();
  }
}

export type MigrationSchema = Awaited<ReturnType<typeof describeMigrationSchema>>;

function targetSchema(orm: MikroORM, data: MigrationSchema): DatabaseSchema {
  const platform = orm.em.getPlatform();
  const schema = new DatabaseSchema(platform, platform.getDefaultSchemaName() ?? 'public');
  schema.setNativeEnums(data.enums);
  for (const entry of data.tables) {
    const table = schema.addTable(entry.name, entry.schema, entry.comment);
    table.nativeEnums = data.enums;
    table.collation = entry.collation;
    table.setPartitioning(entry.partitioning);
    table.setIndexes(entry.indexes);
    table.setChecks(entry.checks);
    table.setForeignKeys(entry.foreignKeys);
    table.setTriggers(entry.triggers);
    table.setPolicies(entry.policies);
    table.rlsEnabled = entry.rlsEnabled;
    table.rlsForced = entry.rlsForced;
    for (const { typeKey, ...column } of entry.columns) {
      const type =
        typeKey && Object.hasOwn(types, typeKey) ? types[typeKey as keyof typeof types] : undefined;
      const mappedType: Column['mappedType'] = type
        ? Type.getType(type)
        : platform.getMappedType(column.type);
      table.addColumn({ ...column, mappedType });
    }
  }
  schema.setNamespaces(new Set(data.namespaces));
  schema.setViews(data.views);
  return schema;
}

export async function diffMigrationSchema(orm: MikroORM, data: MigrationSchema) {
  const from = await DatabaseSchema.create(
    orm.em.getConnection(),
    orm.em.getPlatform(),
    orm.config,
    undefined,
    data.namespaces,
  );
  await from.loadRoutines(orm.em.getConnection(), orm.em.getPlatform(), data.namespaces);
  from.prune(undefined, data.wildcard);
  const target = targetSchema(orm, data);
  target.prune(undefined, data.wildcard);
  orm.schema.getTargetSchema = () => target;
  const sql = await orm.schema.getUpdateSchemaMigrationSQL({
    fromSchema: from,
    wrap: false,
    dropTables: true,
  });
  return ownSql(data.names, sql);
}
