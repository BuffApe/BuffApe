import {
  type HostModulePlace,
  type HostPartSources,
  hostPartSourcesSchema,
  type StudioState,
  viewerSchema,
} from '@buffcore/contracts/workbench';
import { type ReactNode, useMemo } from 'react';
import type { StudioPage } from '../studio/types.ts';
import { HostPartModule } from './host-part-module.tsx';
import { type HostPart, type HostParts, type HostRail, StudioPlaces } from './places.ts';

export { HostPartFailed } from './host-part-module.tsx';

/** What a failure note calls each module place, when the host gave no label of its own. */
const NAMES: Record<HostModulePlace, string> = {
  'top.end': 'host.place.machine',
  'agents.end': 'studio.frame.page.agents',
  'top.below': 'host.place.usage',
  'setup.end': 'host.place.setup',
  'issues.top': 'host.place.issues',
  'side:prototype': 'host.place.prototype',
  'approve:release': 'host.place.release',
  'card:server': 'host.place.server',
};
/** The places whose modules get a subject; inside the studio's own cards they wear the host's badge. */
const SUBJECT_PLACES = new Set<HostModulePlace>([
  'side:prototype',
  'approve:release',
  'card:server',
]);
const BADGED = new Set<HostModulePlace>(['approve:release', 'card:server']);

/** Only validated public viewer fields enter a module, never the state used by old React parts. */
export function StudioHostParts({
  sources,
  state,
  parts,
  page,
  children,
}: {
  sources?: HostPartSources;
  state: StudioState;
  parts?: HostParts;
  page: StudioPage;
  children: ReactNode;
}) {
  const parsed = viewerSchema.safeParse(state.viewer);
  const identity = parsed.success ? JSON.stringify(parsed.data) : undefined;
  const viewer = useMemo(
    () => (identity ? viewerSchema.parse(JSON.parse(identity)) : undefined),
    [identity],
  );
  const checked = hostPartSourcesSchema.safeParse(sources);
  const descriptors = checked.success ? JSON.stringify(checked.data) : undefined;
  const combined = useMemo(() => {
    if (!viewer || !descriptors) return { parts };
    const { rail, label, ...places } = JSON.parse(descriptors) as HostPartSources;
    const result: HostParts = { ...parts };
    for (const [place, source] of Object.entries(places)) {
      const id = place as HostModulePlace;
      const named = Boolean(BADGED.has(id) && label);
      const part: HostPart = {
        id: `module:${id}`,
        ...(BADGED.has(id) && label ? { label } : {}),
        draw: (_state, _passed, subject) => {
          const text =
            SUBJECT_PLACES.has(id) && subject !== undefined ? JSON.stringify(subject) : undefined;
          return (
            <HostPartModule
              key={`${source}:${identity}:${text ?? ''}`}
              source={source}
              viewer={viewer}
              subject={text}
              name={named && label ? label : NAMES[id]}
              named={named}
            />
          );
        },
      };
      result[id] = [...(parts?.[id] ?? []), part];
    }
    // The label travels without rail entries too: the phone tab beside the prototype is named by it.
    if (!rail?.length) return { parts: result, ...(label ? { rail: { label, entries: [] } } : {}) };
    // Each rail entry is a page part with the entry's id; HostRailEntries draws it as a rail row.
    const pages: HostPart[] = rail.map((entry) => ({
      id: `rail:${entry.id}`,
      draw: () => (
        <HostPartModule
          key={`${entry.source}:${identity}`}
          source={entry.source}
          viewer={viewer}
          name={entry.label}
          named
        />
      ),
    }));
    result.page = [...(parts?.page ?? []), ...pages];
    const hostRail: HostRail = {
      ...(label ? { label } : {}),
      entries: rail.map(({ id, label: words, icon }) => ({
        id: `rail:${id}`,
        label: words,
        ...(icon ? { icon } : {}),
      })),
    };
    return { parts: result, rail: hostRail };
  }, [viewer, descriptors, parts, identity]);
  return (
    <StudioPlaces state={state} parts={combined.parts} rail={combined.rail} page={page}>
      {children}
    </StudioPlaces>
  );
}
