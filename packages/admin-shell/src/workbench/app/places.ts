import type { DrawPlaceId, PlaceId, StudioState } from '@buffcore/contracts/workbench';
import { createContext, createElement, type ReactNode, useContext, useState } from 'react';
import type { StudioPage } from '../studio/types.ts';
import { openPrototype } from './prototype.ts';

export interface HostPart {
  id: string;
  /** Host-supplied, already localized badge and navigation label. */
  label?: string;
  /** `subject` is the plain JSON a place with one passes (beside a prototype, a release approval, a server card). */
  draw(state: StudioState, passed?: unknown, subject?: unknown): ReactNode;
}

/** A host's rail entries, drawn as rail rows; each opens its `page` part of the same id. */
export interface HostRail {
  label?: string;
  entries: readonly { id: string; label: string; icon?: string }[];
}

export type HostParts = Partial<Record<DrawPlaceId, readonly HostPart[]>>;
type Selection = { place: DrawPlaceId; id: string; page: StudioPage };

interface PlacesValue {
  state: StudioState;
  parts?: HostParts;
  rail?: HostRail;
  page: StudioPage;
  selected?: Selection;
  select: (place?: DrawPlaceId, id?: string) => void;
}

const PlacesContext = createContext<PlacesValue | null>(null);
export const usePlaces = () => useContext(PlacesContext);

/** Only the two approvals in today's facts can supply a record; the rest stay unknown. */
export function placeApproval(id: PlaceId, state: StudioState) {
  if (id === 'approve:brand') return state.plan?.brand ?? undefined;
  if (id === 'approve:prototype')
    return state.versions?.find((entry) => entry.change === openPrototype(state))?.approved
      ?.approval;
  return undefined;
}

/** A subject as plain JSON: no functions, class instances or shared references reach a part. */
export function plainSubject(subject: unknown): unknown {
  if (subject === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(subject));
  } catch {
    return undefined;
  }
}

/** Only the container supplies facts; the views read this optional rendering input. */
export function StudioPlaces({
  state,
  parts,
  rail,
  page,
  opened,
  children,
}: Pick<PlacesValue, 'state' | 'parts' | 'rail' | 'page'> & {
  /** A host page or tab open from the start (the review scenes draw one open). */
  opened?: Pick<Selection, 'place' | 'id'>;
  children: ReactNode;
}) {
  const [selection, setSelection] = useState<Selection | undefined>(opened && { ...opened, page });
  const selected = selection?.page === page ? selection : undefined;
  return createElement(
    PlacesContext.Provider,
    {
      value: {
        state,
        parts,
        rail,
        page,
        selected,
        select: (place, id) => setSelection(place && id ? { place, id, page } : undefined),
      },
    },
    children,
  );
}
