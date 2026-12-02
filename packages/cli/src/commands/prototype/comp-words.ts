import { createI18n } from '@buffcore/i18n';
import { locale } from './messages.ts';

const en = {
  'comp.person': 'A person approves the look, at every level. An agent cannot.',
  'comp.missing':
    'There is no comp to approve yet: ask the agent to draw the three screens and snapshot them.',
  'comp.changed':
    'The comp changed since this page showed it. Look at the new screens, then approve.',
  'comp.empty': 'The comp snapshot lists no screens: snapshot the comp again.',
  'comp.approved': 'This look is already approved.',
  'comp.identity': 'Set your name in Git (git config user.email) so the approval can name you.',
  'comp.commitFirst': 'Commit first, so the approval can name a commit.',
  'comp.mixed':
    "Snapshot the comp on its own (--scene 'comp/*'): its screens are kept apart from the scenes.",
};

const es: typeof en = {
  'comp.person': 'Una persona aprueba el aspecto, en todos los niveles. Un agente no puede.',
  'comp.missing':
    'Aún no hay un boceto que aprobar: pide al agente que dibuje las tres pantallas y las capture.',
  'comp.changed':
    'El boceto cambió desde que esta página lo mostró. Mira las pantallas nuevas y luego aprueba.',
  'comp.empty': 'La captura del boceto no tiene pantallas: vuelve a capturar el boceto.',
  'comp.approved': 'Este aspecto ya está aprobado.',
  'comp.identity': 'Pon tu nombre en Git (git config user.email) para que la aprobación te nombre.',
  'comp.commitFirst': 'Haz un commit primero, para que la aprobación nombre uno.',
  'comp.mixed':
    "Captura el boceto por separado (--scene 'comp/*'): sus pantallas se guardan aparte de las escenas.",
};

const translator = createI18n({ catalogs: [{ en, es }] });
export const compT = (key: keyof typeof en) => translator.t(locale(), key);
