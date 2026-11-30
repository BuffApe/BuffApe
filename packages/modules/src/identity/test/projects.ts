// Test-only: a made-up package whose parts of an account are projects, with two actions on one
// project, for the rights tests. Made-up IDs only.
import { ok, route, zId } from '@buffcore/contracts';
import { defineModule, handle } from '@buffcore/server';
import { z } from 'zod';
import { defaultRules } from '../../rules/index.ts';
import { parts } from '../rights.ts';

/** Which account each project is in, as a test sets it. */
export const PROJECTS = new Map<string, string>();
/** The projects that went live, in order. */
export const launched: string[] = [];

const projectOf = z.object({ projectId: zId });
const onProject = { type: 'project', param: 'projectId' } as const;

const goLive = route({
  method: 'POST',
  path: '/v1/projects/:projectId/go-live',
  params: projectOf,
  response: ok,
  part: onProject,
  name: 'go_live',
  action: { risk: 'low' },
  mcp: true,
  description: 'Put the project live: its approved build becomes production.',
});
const startChange = route({
  method: 'POST',
  path: '/v1/projects/:projectId/changes',
  params: projectOf,
  response: ok,
  part: onProject,
  name: 'start_change',
  action: { risk: 'low' },
  mcp: true,
  description: 'Start a change on the project.',
});

export const projects = defineModule({
  key: 'projects',
  description: 'Projects in an account, for testing rights.',
  routes: [
    handle(goLive, async ({ params }) => {
      launched.push(params.projectId);
      return { ok: true };
    }),
    handle(startChange, async () => ({ ok: true })),
  ],
  contributes: [
    parts.add({
      project: {
        description: 'A project of the account',
        accountOf: async (_ctx, id) => PROJECTS.get(id) ?? null,
        list: async (_ctx, accountId) =>
          [...PROJECTS]
            .filter(([, account]) => account === accountId)
            .map(([id]) => ({ id, title: `Project ${id.slice(-4)}` })),
      },
    }),
    // Machines run these at once, so only access decides what the doors do.
    defaultRules.add({ action: 'projects.go_live', do: 'run' }),
    defaultRules.add({ action: 'projects.start_change', do: 'run' }),
  ],
});

/** The presets the tests declare: a builder starts changes, a viewer reads who can do what. */
export const accountRoles = {
  builder: ['projects.start_change'],
  viewer: ['identity.list_rights'],
};
