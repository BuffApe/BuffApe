import { aiDoorProblems, type ModuleManifest } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import playground from '../../../apps/playground/src/app.ts';
import tasks from '../../cli/templates/example/apps/api/src/modules/tasks/manifest.ts';
import template from '../../cli/templates/product/apps/api/src/app.ts';

function routesOf(modules: readonly ModuleManifest[]) {
  return modules.flatMap((module) =>
    (module.routes ?? []).map(({ route }) => ({ key: `${module.key}.${route.name}`, route })),
  );
}

describe('every BuffCore route has an AI door', () => {
  it('covers the full playground, including its extensions and own routes', () => {
    const routes = routesOf(playground.modules);
    expect(playground.modules.map((module) => module.key)).toEqual(
      expect.arrayContaining(['feedback', 'payments', 'waitlist', 'notes']),
    );
    expect(routes.length).toBeGreaterThan(0);
    expect(aiDoorProblems(routes)).toEqual([]);
  });

  it('covers the product template as shipped', () => {
    const routes = routesOf(template.modules);
    expect(routes.length).toBeGreaterThan(0);
    expect(aiDoorProblems(routes)).toEqual([]);
  });

  it('covers the example template, including its three task routes', () => {
    // The example overlays the product template with its tasks module.
    const routes = routesOf([...template.modules, tasks]);
    expect(routes.filter(({ key }) => key.startsWith('tasks.')).map(({ key }) => key)).toEqual([
      'tasks.list_tasks',
      'tasks.create_task',
      'tasks.list_all_tasks',
    ]);
    expect(aiDoorProblems(routes)).toEqual([]);
  });
});
