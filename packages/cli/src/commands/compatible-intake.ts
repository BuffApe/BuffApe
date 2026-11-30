import type { ModuleManifest } from '@buffcore/server';

/** Intake routes a reviewer must assess when checking an extension. */
export interface IntakeRoute {
  key: string;
  method: string;
  path: string;
}

export const intakeRoutes = (manifest: ModuleManifest): IntakeRoute[] =>
  (manifest.routes ?? []).flatMap(({ route }) =>
    route.intake
      ? [{ key: `${manifest.key}.${route.name}`, method: route.method, path: route.path }]
      : [],
  );
