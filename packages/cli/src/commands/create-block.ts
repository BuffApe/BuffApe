import { createServer } from 'node:net';
import { t } from './create-steps.ts';

export class CreateRefused extends Error {
  readonly exitCode = 1;
}

export type PortCheck = (port: number) => Promise<boolean>;

/** Ports are identifiers, so ICU receives plain strings in every language. */
export function portText(port: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { useGrouping: false }).format(port);
}

/** Product template: .env.example, compose.yml, admin Vite config and app shell. */
export function productPorts(block: string) {
  const base = Number(block) * 100;
  return {
    api: base,
    admin: base + 1,
    app: base + 2,
    studio: base + 10,
    postgres: base + 32,
    redis: base + 79,
    rustfs: base + 90,
  };
}

/** A block is usable only if this computer can bind each port on every IPv4 address. */
export const portFree: PortCheck = (port) =>
  new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, host: '0.0.0.0' }, () => server.close(() => resolve(true)));
  });

async function takenPorts(block: string, check: PortCheck): Promise<number[]> {
  const ports = Object.values(productPorts(block));
  const free = await Promise.all(ports.map((port) => check(port)));
  return ports.filter((_, i) => !free[i]);
}

/** The first block from 44 whose ports are free and that no other product claims. */
async function firstFree(
  check: PortCheck,
  claimed: ReadonlySet<string>,
  skip?: string,
): Promise<string | null> {
  for (let block = 44; block <= 64; block++) {
    const value = String(block);
    if (value !== skip && !claimed.has(value) && !(await takenPorts(value, check)).length)
      return value;
  }
  return null;
}

/** A block the person names is checked by its ports only; a chosen one also skips claims. */
export async function selectBlock(
  given: string | undefined,
  check: PortCheck,
  claimed: ReadonlySet<string> = new Set(),
): Promise<string> {
  if (given === undefined) {
    const block = await firstFree(check, claimed);
    if (block) return block;
    throw new CreateRefused(t('create.noFreeBlock'));
  }
  const taken = await takenPorts(given, check);
  if (!taken.length) return given;
  const next = await firstFree(check, claimed, given);
  const locale = new Intl.NumberFormat().resolvedOptions().locale;
  const ports = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
    taken.map((port) => portText(port, locale)),
  );
  const hint = next
    ? t('create.freeBlock', { block: portText(Number(next), locale) })
    : t('create.noFreeBlock');
  throw new CreateRefused(t('create.portsTaken', { ports, hint }));
}
