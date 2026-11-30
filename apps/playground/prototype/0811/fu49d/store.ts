export type Orientation = 'portrait' | 'landscape';
export type Device = 'tablet' | 'desktop';
export type Scene = 'welcome' | 'long' | 'empty';
export type Surface = 'app' | 'console';
export type Store = {
  orientation: Orientation;
  device: Device;
  scene: Scene;
  surface: Surface;
  step: number;
};
export type Action =
  | { type: 'rotate'; value: Orientation }
  | { type: 'device'; value: Device }
  | { type: 'scene'; value: Scene }
  | { type: 'surface'; value: Surface }
  | { type: 'next' };
export function act(store: Store, action: Action): Store {
  switch (action.type) {
    case 'rotate':
      return store.device === 'tablet' ? { ...store, orientation: action.value } : store;
    case 'device':
      return { ...store, device: action.value };
    case 'scene':
      return { ...store, scene: action.value };
    case 'surface':
      return { ...store, surface: action.value };
    case 'next':
      return { ...store, step: Math.min(store.step + 1, 3) };
  }
}
/** Sample viewport geometry, not new DeviceFrame contracts or device capabilities. */
export function dimensions(store: Store): [number, number] {
  if (store.device === 'desktop') return [1280, 800];
  return store.orientation === 'portrait' ? [768, 1024] : [1024, 768];
}
