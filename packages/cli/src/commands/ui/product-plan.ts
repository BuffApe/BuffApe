// The plan's changes and the seed scenarios a studio lists, read from `ape change` and
// `ape manifest` in the product's folder: at startup and when a run names an unknown plan id.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PlannedChange } from '@buffcore/admin-shell/workbench';
import { jsonOf } from './commands.ts';
import { startChild } from './runner.ts';
import type { Plan } from './server.ts';

/** One `ape … --json` run's result, or null when it printed none. */
function jsonFrom(args: string[], cwd: string): Promise<Record<string, unknown> | null> {
  return new Promise((done) => {
    const child = startChild({ program: 'ape', args, json: true }, cwd);
    let out = '';
    child.stdout?.on('data', (d: Buffer) => {
      out += d;
    });
    child.once('error', () => done(null));
    child.once('close', () => done(jsonOf(out)));
  });
}

/** The plan's changes and seed scenarios, read at startup or on an unknown run id. */
export async function readProductPlan(cwd: string): Promise<Plan> {
  const [change, manifest] = await Promise.all([
    jsonFrom(['change', '--json'], cwd),
    jsonFrom(['manifest', '--json'], cwd),
  ]);
  const changes = (Array.isArray(change?.changes) ? change.changes : []) as PlannedChange[];
  const modules = (Array.isArray(manifest?.modules) ? manifest.modules : []) as {
    seeds?: string[];
  }[];
  const seeds = [...new Set(modules.flatMap((m) => m.seeds ?? []))];
  return {
    changes: changes.map(({ id, title, type, milestone }) => ({ id, title, type, milestone })),
    seeds,
    // A product from the current template has the prototype home; one made before it does not,
    // and its Prototype section keeps the viewer alone.
    prototypeHome: existsSync(join(cwd, 'prototype', 'home.tsx')),
  };
}
