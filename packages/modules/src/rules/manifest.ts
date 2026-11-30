import { defineModule } from '@buffcore/server';
import { approves } from '../identity/index.ts';
import { RuleEdit } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { routes } from './routes.ts';
import { ruleStep, ruleStepPoint } from './step.ts';
import { approvesAny } from './store.ts';

/** Rules and approvals (core): what each call to an action does, and the calls that wait for a person. */
export default defineModule({
  key: 'rules',
  description:
    "Rules: what a call to an action does, through every door. An action's rules (its packages' defaults, or the Owner's) name who, on what input, and whether the call runs, waits for a person to approve it, or is refused; the first that matches wins. With none, a person's call runs and a machine's or an agent's waits. A waiting call is an inbox item a person approves (it runs once, as who asked) or rejects, in the console; with no screen listing waiting calls (no automation), a call that would wait is refused.",
  requires: { modules: ['inbox'] },
  entities: [RuleEdit],
  migrations,
  routes,
  contributes: [ruleStepPoint.add(ruleStep), approves.add(approvesAny)],
  catalog: { en, es },
});
