/**
 * `processes` in `buffcore.config.ts`: what runs beside the API, declared once. A Node process
 * runs a file of the API's package; a container runs an image pinned by digest, or one built from
 * a folder with a Dockerfile. `ape dev`, CI (`ape services up`), `ape server setup` and `ape deploy`
 * run them from this declaration, `ape services` sizes them, and backups hold their volumes.
 */

/** What a process may use: CPUs (a fraction is fine) and memory in MB. */
export interface ProcessSize {
  cpus: number;
  memoryMb: number;
}

/** What a Node process that declares no size is counted as: an estimate, never a limit. */
export const DEFAULT_PROCESS_SIZE: ProcessSize = { cpus: 0.5, memoryMb: 512 };

interface ProcessBase {
  /** Its name: its output's prefix in `ape dev` (`[worker]`) and its service on the server. */
  name: string;
  /** How many run in production (1 when left out); development and CI run one. */
  count?: number;
}

/** A Node process: `entry` is a TypeScript file relative to the API's folder, e.g. `src/worker.ts`. */
export interface NodeProcess extends ProcessBase {
  entry: string;
  /** Its limit on the server. Left out, it is counted as `DEFAULT_PROCESS_SIZE` and not limited. */
  size?: ProcessSize;
}

/** A container: an image pinned by digest, or one built from a folder of the product. */
export interface ContainerProcess extends ProcessBase {
  /** An image pinned by digest, e.g. `python:3.13.9-alpine@sha256:…`. */
  image?: string;
  /** A folder of the product with a Dockerfile, its build context: `services/<name>`. */
  build?: string;
  /** The port it listens on, which only this computer reaches: `http://127.0.0.1:<port>`. */
  port?: number;
  /** A command run inside it that exits 0 once it is healthy, e.g. `['python', 'health.py']`. */
  health: readonly string[];
  /** Where it keeps data inside, e.g. `/data`: a volume, which backups hold. */
  volume?: string;
  /** Its limit, wherever it runs. */
  size: ProcessSize;
}

export type ProductProcess = NodeProcess | ContainerProcess;

export const isContainer = (process: ProductProcess): process is ContainerProcess =>
  !('entry' in process);

/** Names taken by `ape dev` (`api`, `admin`, `app`) and by the services beside them. */
const RESERVED = ['api', 'admin', 'app', 'postgres', 'redis', 'rustfs', 'caddy', 'ape'];
/** Ports the server's own services use on 127.0.0.1 (the API, Postgres, Redis, Caddy's admin). */
const SERVER_PORTS = [4300, 5432, 6379, 2019];
const inside = (path: string) =>
  !/^([a-zA-Z]:)?[\\/]/.test(path) && !path.split(/[\\/]/).includes('..');

function sizeProblems(name: string, size: ProcessSize | undefined): string[] {
  if (!size) return [];
  const ok = size.cpus > 0 && Number.isInteger(size.memoryMb) && size.memoryMb >= 16;
  return ok
    ? []
    : [`process "${name}" size needs cpus above 0 and memoryMb, a whole number of at least 16`];
}

function containerProblems(p: ContainerProcess, ports: Set<number>): string[] {
  const problems: string[] = [];
  const say = (problem: string) => problems.push(`process "${p.name}" ${problem}`);
  if (p.image && p.build) say('takes an image or a build folder, not both');
  if (!p.image && !p.build) say('needs an entry, an image or a build folder');
  if (p.image && !/^[a-z0-9][\w./:-]*@sha256:[a-f0-9]{64}$/.test(p.image)) {
    say(`image "${p.image}" must be pinned by its digest, e.g. python:3.13.9-alpine@sha256:…`);
  }
  if (p.build !== undefined && (!p.build || !inside(p.build))) {
    say(`build "${p.build}" must be a folder inside the product, e.g. services/${p.name}`);
  }
  if (p.port !== undefined) {
    if (!Number.isInteger(p.port) || p.port < 1024 || p.port > 65535) {
      say(`port ${p.port} must be a whole number from 1024 to 65535`);
    } else if (SERVER_PORTS.includes(p.port)) say(`port ${p.port} is taken on the server`);
    else if (ports.has(p.port)) say(`port ${p.port} is another process's`);
    ports.add(p.port);
    if ((p.count ?? 1) > 1) say('has a port, so it runs once (count 1)');
  }
  if (!p.health?.length || p.health.some((part) => !part)) {
    say("needs a health check: a command run inside it, e.g. ['python', 'health.py']");
  }
  if (p.volume !== undefined && !/^\/[\w./-]+$/.test(p.volume)) {
    say(`volume "${p.volume}" must be a folder inside the container, e.g. /data`);
  }
  if (!p.size) say('needs a size, e.g. { cpus: 0.5, memoryMb: 256 }');
  return problems;
}

/** What is wrong with the declared processes, each problem naming its process. */
export function processProblems(processes: readonly ProductProcess[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const ports = new Set<number>();
  for (const p of processes) {
    const { name } = p;
    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
      problems.push(`process name "${name}" must be lowercase letters, digits and dashes`);
    } else if (RESERVED.includes(name)) {
      problems.push(`process name "${name}" is taken by ape dev or the services beside it`);
    } else if (seen.has(name)) problems.push(`process "${name}" is declared twice`);
    seen.add(name);
    const count = p.count ?? 1;
    if (!Number.isInteger(count) || count < 1) {
      problems.push(`process "${name}" count must be a whole number of at least 1`);
    }
    problems.push(...sizeProblems(name, p.size));
    if (!isContainer(p)) {
      if ('image' in p || 'build' in p) {
        problems.push(`process "${name}" has an entry, so it is a Node process: no image or build`);
      }
      if (!p.entry.endsWith('.ts') || !inside(p.entry)) {
        problems.push(
          `process "${name}" entry "${p.entry}" must be a .ts file inside the API's folder, e.g. src/worker.ts`,
        );
      }
    } else problems.push(...containerProblems(p, ports));
  }
  return problems;
}
