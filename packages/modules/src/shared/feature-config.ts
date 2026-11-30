import type { App, ModuleManifest } from '@buffcore/server';

/**
 * A feature's configuration, kept beside its manifest: `set` when the module is made, `get` from
 * the app it is composed in, which throws while the feature is off.
 */
export function featureConfig<C>(key: string) {
  const configs = new WeakMap<ModuleManifest, C>();
  return {
    set(manifest: ModuleManifest, config: C): void {
      configs.set(manifest, config);
    },
    get(app: App): C {
      const manifest = app.modules.find((m) => m.key === key);
      const config = manifest && configs.get(manifest);
      if (!config) throw new Error(`The ${key} feature is not turned on`);
      return config;
    },
  };
}
