// The product's image, as `ape deploy` builds it: decided here and nowhere else, a pure function
// of the plan, so a test reads exactly what the server runs. It is built from the commit (the
// context is `git archive`, so no .env or other uncommitted file can reach it), installs only
// what the API's package depends on, and carries the admin console's files, and the web app's, for
// the server to copy.
import { createHash } from 'node:crypto';
import { packagesLabel, systemPackageLines } from './system-packages.ts';

/** Node 24.20.0, the newest 24 at least two weeks old when S32 was built, by its digest. */
export const NODE_IMAGE =
  'node:24.20.0-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e';
/** The Docker CLI alone (backups run pg_dump in the Postgres image through the server's Docker). */
export const DOCKER_CLI_IMAGE =
  'docker:29.8.1-cli@sha256:018edbc908e08fcc9dbf029c812c34251e9b4719e6f71ca0e5eae2a987d014ca';
/** Where the console's files wait in the image until deploy copies them to `/srv/<name>/admin`. */
export const CONSOLE_DIR = '/console';
/** Where the web app's files wait in the image until deploy copies them to `/srv/<name>/app`. */
export const WEB_DIR = '/web';
/**
 * The API's address the web app is built with, which deploy replaces with the server's when it
 * copies the files out: the app's address is in its code (as `ape build web` makes it), so this
 * keeps the image naming no server, as the console does with `/console.json`.
 */
export const WEB_API_URL = 'https://ape-api.invalid';

export interface ImagePlan {
  /** The product's name: the image's tag (`<name>`) and its label. */
  name: string;
  /** The commit the image is built from (`APE_RELEASE`, which `/health` answers). */
  commit: string;
  /** pnpm's version, from the workspace's `packageManager`. */
  pnpm: string;
  /**
   * Folders from the workspace's root (`.` for the root itself): the product's, the API's, the
   * console's, and the web app's when the product has one.
   */
  dirs: { product: string; api: string; admin: string; app?: string };
  /** The packages' names, for pnpm's filters (the product's: its `buffcore.config.ts`, which the console reads). */
  packages: { product: string; api: string; admin: string; app?: string };
  /**
   * BuffCore's packages are the workspace's TypeScript, `.tsx` included (BuffCore's own
   * repository): every process runs through tsx, as in development, from the product's own
   * dependencies. A product installed from the registry runs BuffCore's built JavaScript.
   */
  sources?: boolean;
  /** Debian packages the API's own programs need (`server.systemPackages`); none, no lines. */
  systemPackages?: readonly string[];
}

/** A folder in the image: `/app` and the workspace path under it. */
const at = (base: string, dir: string) => (dir === '.' ? base : `${base}/${dir}`);

const store = 'RUN --mount=type=cache,id=ape-pnpm,target=/pnpm/store \\';
const install = 'pnpm install --frozen-lockfile --store-dir /pnpm/store';

/** The web app's stage, exported as `ape build web` does, with the stand-in API address. */
function web({ dirs, packages }: ImagePlan): string {
  if (!dirs.app || !packages.app) return '';
  return `
FROM base AS web
# The web app, as ape build web exports it, with the console's dependencies. Its API address is a
# stand-in that deploy replaces with the server's when it copies the files out.
${store}
    ${install} --filter "${packages.app}..." --filter "${packages.product}" --filter "${packages.api}..." \\
 && NODE_ENV=production EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=${WEB_API_URL} pnpm --dir ${dirs.app} exec expo export --platform web --output-dir ${WEB_DIR}
`;
}

/** The Dockerfile, without its label. */
function body(plan: ImagePlan): string {
  const { name, commit, pnpm, dirs, packages, sources, systemPackages } = plan;
  return `# ${name}'s image, from ape deploy: the commit ${commit}, built on the developer's computer and
# loaded on the server, never pushed to a registry. Only what the API's package depends on is
# installed; the admin console and the web app are built in stages of their own and only their
# files are kept. Nothing in it names a server: the console reads its addresses when it starts
# (/console.json) and deploy writes the server's into the web app's files, so one image runs in
# staging and in production.
FROM ${NODE_IMAGE} AS base
RUN npm install --global --no-fund --no-audit pnpm@${pnpm}
WORKDIR /src
COPY . .

FROM base AS api
# The image is Debian (glibc): a package built for musl never runs in it (pnpm installs both
# when a package doesn't say which it needs; the Claude Agent SDK's binary alone is 224 MB).
# The product's own dependencies too: the API and ape read its buffcore.config.ts.
${store}
    ${install} --prod --filter-prod "${packages.api}..." --filter-prod "${packages.product}" \\
 && find node_modules/.pnpm -maxdepth 1 -name '*-musl@*' -exec rm -rf {} +

FROM base AS console
# The console may import the API's route contracts (src/modules/<name>/contract.ts), so the
# API's dependencies are installed here too.
${store}
    ${install} --filter "${packages.admin}..." --filter "${packages.product}" --filter "${packages.api}..." \\
 && pnpm --dir ${dirs.admin} run build
${web(plan)}
FROM ${NODE_IMAGE}
# No package manager in a release: it installs nothing, and deploy refuses development tooling.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \\
 && cd /usr/local/bin && rm -f npm npx corepack yarn yarnpkg
${systemPackageLines(systemPackages)}COPY --from=${DOCKER_CLI_IMAGE} /usr/local/bin/docker /usr/local/bin/docker
COPY --from=api /src /app
COPY --from=console /src/${dirs.admin}/dist ${CONSOLE_DIR}
${dirs.app ? `COPY --from=web ${WEB_DIR} ${WEB_DIR}\n` : ''}WORKDIR ${at('/app', dirs.product)}
ENV NODE_ENV=production APE_RELEASE=${commit.slice(0, 12)} PATH=${at('/app', dirs.api)}/node_modules/.bin:$PATH${sources ? ' NODE_OPTIONS=--import=tsx' : ''}
# The API and processes run as node; compose runs one-off commands (ape) as root.
USER node
`;
}

/**
 * The Dockerfile and its source: a hash of everything the image is made from (the commit, the
 * versions above and the system packages). The image carries it as a label, so deploy sees when the server
 * already runs exactly this.
 */
export function dockerfile(plan: ImagePlan): { text: string; source: string } {
  const text = body(plan);
  const source = createHash('sha256').update(text).digest('hex').slice(0, 16);
  return {
    text: `${text}LABEL ape.product="${plan.name}" ape.source="${source}"${packagesLabel(plan.systemPackages)}\n`,
    source,
  };
}
