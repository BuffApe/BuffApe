import { levelBody } from '@buffcore/contracts/workbench';
import { agentsFileText, mainAgentsRoot, readAgentsFile, writeAgentsFile } from '../agents-file.ts';
import { personForTurn } from './chat/person.ts';
import { hostT, levelElsewhere } from './host.ts';
import { publishSave } from './host-save.ts';
import { factsChanged, mergeEvent } from './merge-events.ts';
import { afterLevel } from './merge-withdraw.ts';
import type { UiRoute } from './routes.ts';
import { studioSave } from './save-route.ts';

/** A person's settings action: save only this selection, even while a turn is running. */
export function levelRoute(root: string): UiRoute {
  return {
    method: 'POST',
    path: '/api/level',
    right: 'settings',
    handle: async (request) => {
      const { body, identity, hosted, level: control } = request;
      if (control) return { status: 409, body: levelElsewhere(control) };
      const { level, neverAsk } = levelBody.parse(await body());
      const person = personForTurn({ identity, hosted });
      if (!person) return { status: 403, body: { error: hostT('ui.host.private') } };
      const target = mainAgentsRoot(root);
      let content = '';
      // Read and written inside the save lock: a save refused as busy never changes the working
      // file, and so never lands under another save's commit; the next starts from this one.
      const write = async () => {
        const file = (await readAgentsFile(target)) ?? {
          default: 'claude',
          work: {},
          level: 'guide',
        };
        // Never ask lives only with Autopilot: another level clears it, so coming back starts off.
        const { neverAsk: saved, ...rest } = file;
        const next =
          level === 'auto' && (neverAsk ?? saved)
            ? { ...rest, level, neverAsk: true }
            : { ...rest, level };
        content = await agentsFileText(target, next);
        if (request.save) return;
        await writeAgentsFile(target, next);
        factsChanged('levels', 'unsaved');
        if (level !== 'auto') mergeEvent('level', target);
      };
      const result = await studioSave(
        target,
        { step: 'level' },
        person.hosted ? person.identity.viewer : undefined,
        undefined,
        {
          write,
          ...(request.save && {
            source: request,
            prepare: () => publishSave(target, 'level', 'plan/agents.md', content, request),
          }),
        },
      );
      if (level !== 'auto') await afterLevel(target);
      return { status: result.ok ? 202 : 409, body: result };
    },
  };
}
