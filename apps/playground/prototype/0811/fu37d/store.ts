/** In-memory drawing only. No process, filesystem, environment or approval access. */
export type Source = { checkout: string; commit: string };
export type Store = {
  source: Source;
  dirty: boolean;
  servers: boolean;
  status: 'idle' | 'serversNeeded' | 'running' | 'stopped' | 'failed' | 'passed' | 'recorded';
  operation: number;
  run?: Source;
  proof?: Source;
  failedScenes: string[];
};
export type Action =
  | { type: 'snapshot' }
  | { type: 'stop' }
  | { type: 'finish'; operation: number; failedScenes: string[] }
  | { type: 'edit' }
  | { type: 'save' }
  | { type: 'servers'; ready: boolean }
  | { type: 'record' };
const same = (a: Source | undefined, b: Source) =>
  a?.checkout === b.checkout && a.commit === b.commit;
export const canRecord = (s: Store) => s.status === 'passed' && !s.dirty && same(s.proof, s.source);

export function act(s: Store, a: Action): Store {
  switch (a.type) {
    case 'snapshot':
      if (s.dirty || s.status === 'running') return s;
      return {
        ...s,
        status: s.servers ? 'running' : 'serversNeeded',
        operation: s.operation + 1,
        run: s.servers ? { ...s.source } : undefined,
        proof: undefined,
        failedScenes: [],
      };
    case 'stop':
      return s.status === 'running' ? { ...s, status: 'stopped', proof: undefined } : s;
    case 'finish':
      return finish(s, a);
    case 'edit':
      return {
        ...s,
        dirty: true,
        status: 'idle',
        proof: undefined,
        run: undefined,
        failedScenes: [],
      };
    case 'save':
      return s.dirty
        ? { ...s, dirty: false, source: { ...s.source, commit: 'sample-b' }, status: 'idle' }
        : s;
    case 'servers':
      return {
        ...s,
        servers: a.ready,
        ...(s.status === 'running' && !a.ready
          ? { status: 'stopped' as const, proof: undefined }
          : {}),
      };
    case 'record':
      return canRecord(s) ? { ...s, status: 'recorded' } : s;
  }
}

function finish(s: Store, a: Extract<Action, { type: 'finish' }>): Store {
  if (s.status !== 'running' || a.operation !== s.operation || s.dirty || !same(s.run, s.source))
    return s;
  return {
    ...s,
    status: a.failedScenes.length ? 'failed' : 'passed',
    failedScenes: [...a.failedScenes],
    proof: a.failedScenes.length ? undefined : s.run,
  };
}
