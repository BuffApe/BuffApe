// `ape services [--json]`, and `services` in `ape manifest`: every process the product runs, the
// API first, with its size and count, and the totals per environment, from `buffcore.config.ts`
// alone. The cloud sizes boxes, staging and production from it (docs/plans/work-model.md).
import {
  DEFAULT_PROCESS_SIZE,
  isContainer,
  type NodeProcess,
  type ProcessSize,
  type ProductConfig,
} from '@buffcore/config';

/** One process as `ape services` lists it. */
export interface ServiceRow {
  name: string;
  kind: 'node' | 'container';
  /** A Node process's entry (from the API's folder), a container's pinned image, or its build folder. */
  from: string;
  size: ProcessSize;
  /** `declared`: its limit; `default`: BuffCore's estimate for a Node process, not a limit. */
  sizeFrom: 'declared' | 'default';
  /** How many run in production; development and CI run one. */
  count: number;
  port: number | null;
  volume: string | null;
}

/** What one environment runs: how many instances, and their CPUs and memory together. */
export interface ServiceTotal {
  instances: number;
  cpus: number;
  memoryMb: number;
}

export interface Services {
  processes: ServiceRow[];
  totals: { development: ServiceTotal; production: ServiceTotal };
}

/** Every process the product runs: the API, then what `processes` declares, in its order. */
export function servicesOf(product: Pick<ProductConfig, 'processes'>): Services {
  const api: NodeProcess = { name: 'api', entry: 'src/server.ts' };
  const processes = [api, ...(product.processes ?? [])].map((p): ServiceRow => {
    const container = isContainer(p);
    return {
      name: p.name,
      kind: container ? 'container' : 'node',
      from: container ? ((p.image ?? p.build) as string) : p.entry.replaceAll('\\', '/'),
      size: p.size ?? DEFAULT_PROCESS_SIZE,
      sizeFrom: p.size ? 'declared' : 'default',
      count: p.count ?? 1,
      port: (container && p.port) || null,
      volume: (container && p.volume) || null,
    };
  });
  const total = (copies: (row: ServiceRow) => number): ServiceTotal => ({
    instances: processes.reduce((sum, row) => sum + copies(row), 0),
    // In hundredths, so 0.1 + 0.2 adds up to 0.3.
    cpus:
      processes.reduce((sum, row) => sum + Math.round(row.size.cpus * 100) * copies(row), 0) / 100,
    memoryMb: processes.reduce((sum, row) => sum + row.size.memoryMb * copies(row), 0),
  });
  return {
    processes,
    totals: { development: total(() => 1), production: total((row) => row.count) },
  };
}

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const sized = (size: ProcessSize) =>
  `${number.format(size.cpus)} CPU, ${number.format(size.memoryMb)} MB`;

/** `ape services`' words: a line per process, then the totals. */
export function serviceLines(services: Services): string[] {
  const rows = services.processes.map((row) => [
    row.name,
    row.kind,
    row.from,
    `${sized(row.size)}${row.sizeFrom === 'default' ? ' (estimate)' : ''}`,
    `×${row.count}`,
    [row.port ? `127.0.0.1:${row.port}` : '', row.volume ? `volume ${row.volume}` : '']
      .filter(Boolean)
      .join(', '),
  ]);
  const widths = rows[0]?.map((_, i) => Math.max(...rows.map((r) => r[i]?.length ?? 0))) ?? [];
  const total = (label: string, t: ServiceTotal) => `${label}: ${t.instances} running, ${sized(t)}`;
  return [
    ...rows.map((r) =>
      r
        .map((cell, i) => cell.padEnd(widths[i] ?? 0))
        .join('  ')
        .trimEnd(),
    ),
    '',
    total('Development and CI', services.totals.development),
    total('Production', services.totals.production),
    'Postgres, Redis and the bucket are not counted. An estimate is not a limit: declare a size to set one.',
  ];
}
