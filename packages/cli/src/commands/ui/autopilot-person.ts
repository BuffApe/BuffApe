import { execFileSync } from 'node:child_process';
import type { Right } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { en } from './autopilot.en.ts';
import { es } from './autopilot.es.ts';
import { personForTurn, type TurnPerson } from './chat/person.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const autoLocale = () =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
export const autoT = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(autoLocale(), key, values);
export class AutoAsk extends Error {}

export function autoPerson(root: string, source: TurnPerson | undefined, right: Right) {
  const person = personForTurn(source);
  if (!person) throw new AutoAsk(autoT('auto.identity'));
  const { viewer } = person.identity;
  if (viewer.rights !== 'all' && !viewer.rights.includes(right))
    throw new AutoAsk(autoT('auto.right', { right }));
  const by = person.hosted
    ? (viewer.email ?? viewer.name)
    : execFileSync('git', ['config', 'user.email'], {
        cwd: root,
        encoding: 'utf8',
        stdio: 'pipe',
        windowsHide: true,
      }).trim();
  if (!by.trim()) throw new AutoAsk(autoT('auto.identity'));
  return {
    by,
    role: person.hosted ? viewer.role : undefined,
    viewer: person.hosted ? viewer : undefined,
  };
}
