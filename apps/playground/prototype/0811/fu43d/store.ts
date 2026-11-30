// Synthetic facts only. No executable, config, credentials or discovery probe is read.
export interface Store {
  readiness: 'missing' | 'setup' | 'ready';
  desktopReported: boolean;
  path: 'native' | 'wsl';
  check: 'idle' | 'pending' | 'failed';
  savedChoice: 'codex';
  assigned: boolean;
}
export type Action =
  | { type: 'path'; value: Store['path'] }
  | { type: 'desktopReport' }
  | { type: 'recheck' }
  | { type: 'result'; ready: boolean }
  | { type: 'assign' };

export function canAssign(s: Store) {
  return s.readiness === 'ready' && s.check === 'idle';
}
export function act(s: Store, a: Action): Store {
  switch (a.type) {
    case 'path':
      return a.value === s.path && s.readiness !== 'missing'
        ? s
        : { ...s, path: a.value, readiness: 'setup', check: 'idle', assigned: false };
    case 'desktopReport':
      return { ...s, desktopReported: true };
    case 'recheck':
      return {
        ...s,
        readiness: s.readiness === 'ready' ? 'setup' : s.readiness,
        check: 'pending',
        assigned: false,
      };
    case 'result':
      return s.check !== 'pending'
        ? s
        : a.ready
          ? { ...s, readiness: 'ready', check: 'idle' }
          : { ...s, check: 'failed' };
    case 'assign':
      return canAssign(s) ? { ...s, assigned: true } : s;
  }
}
