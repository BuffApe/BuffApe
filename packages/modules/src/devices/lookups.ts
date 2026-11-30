import type { EntityManager } from '@buffcore/db';
import { Device } from './entities.ts';

/** What other packages read of devices (kernel contract §7): plain values, never the entity. */

/** Devices' names by ID, for the delivery log; an ID not found is left out. */
export async function deviceNames(
  em: EntityManager,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await em.find(Device, { id: { $in: [...ids] } });
  return new Map(rows.map((d) => [d.id, d.name]));
}

/** An account's devices' IDs, for its deletion. */
export async function accountDeviceIds(em: EntityManager, accountId: string): Promise<string[]> {
  const rows = await em.find(Device, { accountId }, { fields: ['id'] });
  return rows.map((d) => d.id);
}
