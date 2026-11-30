export type Change = {
  id: string;
  title: 'welcome' | 'details';
  prototype: { version: number; approvedVersion: number | null } | null | 'unknown';
};
export type Store = {
  changes: Change[];
  selected: string | null;
  page: 'work' | 'prototype';
  composer: boolean;
  draft: string;
  queued: { change: string; version: number; text: string } | null;
};
export type Action =
  | { type: 'select'; id: string | null }
  | { type: 'prototype' | 'back' | 'compose' }
  | { type: 'draft'; text: string }
  | { type: 'code'; change: string; version: number }
  | { type: 'sample-ready' };

export function selectedChange(s: Store) {
  return s.changes.find((c) => c.id === s.selected);
}

export function prerequisite(s: Store) {
  const change = selectedChange(s);
  if (!change) return 'no-change';
  const p = change.prototype;
  if (p === 'unknown') return 'unknown';
  if (!p) return 'missing';
  return p.approvedVersion === p.version ? 'ready' : 'unapproved';
}

/** Sample actions only. No coding adapter, approval writer or network is present. */
export function act(s: Store, a: Action): Store {
  switch (a.type) {
    case 'select':
      return { ...s, selected: a.id, page: 'work', draft: '', queued: null };
    case 'prototype':
      return selectedChange(s) ? { ...s, page: 'prototype' } : s;
    case 'back':
      return { ...s, page: 'work' };
    case 'compose':
      return { ...s, composer: true };
    case 'draft':
      return { ...s, draft: a.text, queued: null };
    case 'sample-ready':
      return {
        ...s,
        changes: s.changes.map((c) =>
          c.id === s.selected ? { ...c, prototype: { version: 2, approvedVersion: 2 } } : c,
        ),
        draft: '',
        queued: null,
      };
    case 'code': {
      const c = selectedChange(s);
      if (
        s.page !== 'work' ||
        !s.composer ||
        !s.draft.trim() ||
        prerequisite(s) !== 'ready' ||
        c?.id !== a.change ||
        !c.prototype ||
        c.prototype === 'unknown' ||
        c.prototype.version !== a.version
      )
        return s;
      return { ...s, queued: { change: c.id, version: a.version, text: s.draft.trim() } };
    }
  }
}
