import type { DrawPlaceId, PlaceId, StudioState } from '@buffcore/contracts/workbench';
import { createContext, createElement, type ReactNode, useContext, useState } from 'react';
import type { StudioPage } from '../studio/types.ts';
import { openPrototype } from './prototype.ts';

export interface HostPart {
  id: string;
  /** Host-supplied, already localized badge and navigation label. */
  label?: string;
  draw(state: StudioState, passed?: unknown): ReactNode;
}

export type HostParts = Partial<Record<DrawPlaceId, readonly HostPart[]>>;
type Selection = { place: DrawPlaceId; id: string; page: StudioPage };

interface PlacesValue {
  state: StudioState;
  parts?: HostParts;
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

/** Only the container supplies facts; the views read this optional rendering input. */
export function StudioPlaces({
  state,
  parts,
  page,
  children,
}: Pick<PlacesValue, 'state' | 'parts' | 'page'> & { children: ReactNode }) {
  const [selection, setSelection] = useState<Selection>();
  const selected = selection?.page === page ? selection : undefined;
  return createElement(
    PlacesContext.Provider,
    {
      value: {
        state,
        parts,
        page,
        selected,
        select: (place, id) => setSelection(place && id ? { place, id, page } : undefined),
      },
    },
    children,
  );
}
