import { dirname, extname, relative, resolve } from 'node:path';
import type { Scene, Surface } from '@buffcore/config';
import { pageOptions } from './browser.ts';
import type { Run } from './scene.ts';
import {
  catalogInput,
  type Imports,
  loaders,
  moduleEffects,
  type SurfaceEntry,
  virtualInput,
} from './snapshot-bundle.ts';
import {
  pathIn,
  resolutionAlternatives,
  resolutionSettings,
  runtimeExternal,
  slash,
  type snapshotDependencies,
} from './snapshot-dependencies.ts';
import { plainData, sha256 } from './snapshot-hashes.ts';
import { knownDeferred, registry, registryConsumer } from './snapshot-registry.ts';
import { appBootstrap, snapshotFiles } from './snapshot-report.ts';

type Dependencies = ReturnType<typeof snapshotDependencies>;
type Walk = NonNullable<Awaited<ReturnType<Dependencies['walk']>>>;
type Digests = readonly (readonly [string, string])[];

const CODE = new Set(['ts', 'tsx', 'js', 'jsx']);
const editable = (root: string, file: string) =>
  pathIn(root, file) && !slash(file).includes('/node_modules/');
const sharedName = /(?:^|\/)(?:design\/|(?:global|styles|setup|store|shell|rail)(?:[./-]|$))/i;

function walkFrom(edges: ReadonlyMap<string, readonly string[]>, starts: Iterable<string>) {
  const visited = new Set<string>();
  const pending = [...starts];
  for (const file of pending) {
    if (visited.has(file)) continue;
    visited.add(file);
    for (const path of edges.get(file) ?? []) pending.push(path);
  }
  return visited;
}

/** The page a scene is drawn in: its own frame's size, in one key order. */
export function scenePage(run: Run, scene: Scene) {
  const { width, height } = run.frames[scene.frame];
  return pageOptions({ width, height });
}

export interface SceneGraph {
  topology: unknown;
  files: Digests;
  setup: Digests;
  view(name: string): Digests | undefined;
}

export function sceneCandidates(
  root: string,
  scenes: readonly Scene[],
  run: Run,
  deps: Dependencies,
) {
  const reuse = new Map<string, string>();
  const assets = new Map<string, ReadonlySet<string>>();
  const surfaces = new Set(scenes.map(({ surface }) => surface));
  return {
    reuse,
    assets,
    signature: '',
    /** F113c's shared inputs: public values and tools, the theme, `design/`, each shell's own parts. */
    parts: undefined as string | undefined,
    async compare(
      inputs: ReadonlyMap<
        Surface,
        { graph: SceneGraph | undefined; settings: unknown; pageAssets: string[]; whole?: boolean }
      >,
      shared: string,
    ) {
      const graphs = [...inputs].flatMap(([name, { graph, settings }]) =>
        graph ? [[name, settings, graph] as const] : [],
      );
      const design = await snapshotFiles(resolve(root, 'design'))
        .then((files) =>
          Promise.all(
            files.map(async (file) => [slash(relative(root, file)), await deps.digest(file)]),
          ),
        )
        .catch(() => undefined);
      if (!design || graphs.length !== surfaces.size) return;
      const setup = sha256(
        JSON.stringify([
          'snapshot-scene-inputs-v3',
          shared,
          design,
          run.product,
          scenes.map(({ key, surface, view, frame }) => [key, surface, view, frame]),
          graphs.map(([name, settings, graph]) => [name, settings, graph.topology, graph.setup]),
        ]),
      );
      const whole = sha256(
        JSON.stringify(['whole-graphs', setup, graphs.map(([, , g]) => g.files)]),
      );
      this.signature = whole;
      this.parts = sha256(
        JSON.stringify([shared, design, run.product, graphs.map(([n, s, g]) => [n, s, g.setup])]),
      );
      const commonAssets = graphs.flatMap(([, , graph]) =>
        graph.setup.map(([file]) => resolve(root, file)),
      );
      const viewAssets = new Map<Digests, ReadonlySet<string>>();
      for (const scene of scenes) {
        const input = inputs.get(scene.surface);
        if (!input || typeof scene.view !== 'string') continue;
        const files = input.whole ? input.graph?.files : input.graph?.view(scene.view);
        const binding = files ? ['view', setup, files] : ['coarse', whole];
        // A scene whose props hold code (handlers) is never reused across commits: a function's
        // text can stay the same while its helpers change. Its requests are still proven for the
        // journal, which keeps a finished scene only for a run of the same source.
        if (plainData(scene))
          reuse.set(scene.key, sha256(JSON.stringify([binding, scene, scenePage(run, scene)])));
        if (!input.graph) continue;
        const covered = files ?? input.graph.files;
        const known =
          viewAssets.get(covered) ??
          new Set([
            ...commonAssets,
            ...input.pageAssets,
            ...covered.map(([file]) => resolve(root, file)),
          ]);
        viewAssets.set(covered, known);
        assets.set(scene.key, known);
      }
    },
  };
}

export async function sceneGraph(
  root: string,
  catalog: string,
  entry: SurfaceEntry,
  walk: Walk,
  deps: Dependencies,
  locales: readonly string[],
  eager: boolean,
): Promise<SceneGraph | undefined> {
  try {
    return await readGraph(root, catalog, entry, walk, deps, locales, eager);
  } catch {
    return;
  }
}

async function readGraph(
  root: string,
  catalog: string,
  entry: SurfaceEntry,
  walk: Walk,
  deps: Dependencies,
  locales: readonly string[],
  eager: boolean,
) {
  const inputs = Object.entries(walk.meta.inputs);
  const names = new Set(inputs.map(([name]) => name));
  const nameOf = (file: string) => slash(relative(root, file));
  const fileOf = (name: string) => (name === catalogInput ? catalog : resolve(root, name));
  const registryName = nameOf(entry.registry);
  const importing = inputs.filter(
    ([name, { imports }]) =>
      name !== '<stdin>' && imports.some(({ path }) => path === registryName),
  );
  const routing = await registry(
    entry.registry,
    walk.meta.inputs[registryName]?.imports ?? [],
    deps,
    eager,
  );
  const consumers = await Promise.all(
    importing.map(([name, { imports }]) => registryConsumer(entry, fileOf(name), imports, deps)),
  );
  const split = routing && consumers.every(Boolean);
  const full = new Map<string, string[]>();
  const common = new Map<string, string[]>();
  const onLoad = new Set([registryName, ...entry.roots.map(nameOf)]);
  const routes = new Set(entry.routes.map(nameOf));
  const reexports = new Map<string, readonly string[]>();
  const files = new Map<string, readonly [string, string]>();
  const addFile = async (name: string, file: string) => {
    files.set(name, [nameOf(file), await deps.digest(file)]);
  };
  if (entry.surface === 'app') {
    const boot = await appBootstrap(entry.dir, deps.read);
    if (boot) {
      onLoad.add(nameOf(boot));
      await addFile(nameOf(boot), boot);
    }
  }
  const safe = await Promise.all(
    inputs.map(async ([name, input]) => {
      const file = fileOf(name);
      const imports = input.imports;
      const virtual = virtualInput(name);
      const local = !virtual && editable(root, file);
      if (imports.some((edge) => !edge.external && !names.has(edge.path))) return false;
      const external = imports
        .filter(
          ({ external, kind, path }) =>
            external &&
            !(kind === 'url-token' && /^(data:|#)/.test(path)) &&
            !imports.some((edge) => !edge.external && edge.original === path),
        )
        .map(({ path }) => path);
      if (external.length && (await runtimeExternal(file, external, deps.read))) return false;
      const deferred = imports.filter(({ kind }) => kind === 'dynamic-import');
      // A registry's lazy view in a form `lazyViews` does not read stays a shared input: its
      // files bind every scene, and its own scenes fall back to the whole graph (never everyone's
      // reuse lost to one declaration).
      const planned =
        name === registryName && !!routing && deferred.every(({ external }) => !external);
      if (
        local &&
        deferred.length &&
        !planned &&
        !(await knownDeferred(entry, file, deferred, locales, deps))
      )
        return false;
      const assets = virtual ? [] : await deps.assets(file);
      if (!assets) return false;
      const paths = (edges: Imports) =>
        edges
          .filter(({ external }) => !external)
          .map(({ path }) => path)
          .concat(assets.map((asset) => nameOf(resolve(dirname(file), asset))));
      full.set(name, paths(imports));
      common.set(
        name,
        paths(split && name === registryName ? routing.setup : imports).filter(
          (target) => !split || target !== registryName,
        ),
      );
      if (!virtual) {
        if (walk.unproven.has(file)) return false;
        const loader = loaders[extname(file).toLowerCase()];
        if (local) {
          for (const edge of imports) {
            if (edge.external || virtualInput(edge.path) || edge.path === catalogInput) continue;
            const target = fileOf(edge.path);
            if (!editable(root, target)) continue;
            if (resolutionAlternatives(file, edge.original, target).length) return false;
          }
        }
        for (const asset of assets) {
          const path = resolve(dirname(file), asset);
          await addFile(nameOf(path), path);
        }
        // Bind the original scene catalog if esbuild retains its initialization.
        if (name !== catalogInput || eager || walk.selected.has(name)) await addFile(name, file);
        if (name === catalogInput || !local || loader === 'css' || sharedName.test(name)) {
          onLoad.add(name);
        } else if (name !== registryName && loader && CODE.has(loader)) {
          const effects = await moduleEffects(file, deps);
          if (!effects || effects.initializes || (routes.has(name) && !effects.defaultOnly))
            onLoad.add(name);
          if (effects?.exports.length) reexports.set(name, effects.exports);
        }
      }
      return true;
    }),
  );
  if (safe.includes(false)) return;
  const entries = [...files].sort(([a], [b]) => a.localeCompare(b));
  const digests = (selected?: Set<string>, omit?: Set<string>) =>
    entries.flatMap(([name, digest]) =>
      !omit?.has(name) && (!selected || selected.has(name)) ? [digest] : [],
    );
  const shared = walkFrom(common, onLoad);
  for (const route of routes) shared.add(route);
  const views = new Map<string, Digests>();
  return {
    topology: [
      await resolutionSettings(root, [...files.keys()].map(fileOf), deps),
      inputs
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, { imports }]) => [name, imports, full.get(name), reexports.get(name)]),
    ],
    files: digests(),
    setup: digests(shared),
    view(name: string) {
      const file = split && routing.named.get(name);
      if (!file) return;
      const matched = views.get(file) ?? digests(walkFrom(full, [file]), shared);
      views.set(file, matched);
      return matched;
    },
  };
}
