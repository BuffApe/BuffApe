import { createOrm } from '@buffcore/db';

const orm = await createOrm({ url: process.env.DATABASE_URL ?? '', entities: [], poolMax: 1 });
try {
  await orm.connect();
  await orm.em.getConnection().execute('select 1');
} finally {
  await orm.close();
}
