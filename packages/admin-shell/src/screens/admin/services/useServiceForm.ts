// What the Owner has typed on a service's page and not saved: plain fields, and new secrets in the
// inputs Replace (or Set) opened. An empty secret input is no change, so saving never clears a
// secret by accident; an emptied plain field clears it.
import { useState } from 'react';
import type { ServiceFieldsProps } from './ServiceFields.tsx';
import type { ServiceRow } from './types.ts';

type Edits = Record<string, string>;

export function useServiceForm(service: Pick<ServiceRow, 'fields'> | undefined) {
  const [edits, setEdits] = useState<Edits>({});
  const [replacing, setReplacing] = useState<readonly string[]>([]);
  const secret = (key: string) => service?.fields.find((f) => f.key === key)?.secret === true;
  const drop = (key: string) => setEdits(({ [key]: _gone, ...rest }) => rest);

  const props: Omit<ServiceFieldsProps, 'fields'> = {
    edits,
    replacing,
    onField: (key, value) =>
      secret(key) && value === '' ? drop(key) : setEdits((e) => ({ ...e, [key]: value })),
    onReplace: (key) => setReplacing((r) => (r.includes(key) ? r : [...r, key])),
    onKeep: (key) => {
      setReplacing((r) => r.filter((k) => k !== key));
      drop(key);
    },
  };
  return {
    props,
    /** The fields to send: only what changed. */
    edits,
    /** Saved: the page shows the stored values again. */
    reset: () => {
      setEdits({});
      setReplacing([]);
    },
  };
}
