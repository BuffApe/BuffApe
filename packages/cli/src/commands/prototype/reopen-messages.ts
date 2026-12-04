// Words for reopening an AI approval (S4), in English and Spanish.
import { createI18n } from '@buffcore/i18n';
import { locale } from './messages.ts';

const en = {
  'reopen.none': '{change} has no AI approval to reopen.',
  'reopen.help': 'Reopen an AI approval so the version waits for a person (a person only)',
  'reopen.done': '{change}: the AI approval is reopened; the version waits for a person.',
  'reopen.aiMark': ' (approved by AI, a person may reopen it)',
  'reopen.host': 'This host cannot reopen an AI approval from the studio. Ask whoever runs it.',
};
const es: typeof en = {
  'reopen.none': '{change} no tiene una aprobación de IA que reabrir.',
  'reopen.help':
    'Reabre una aprobación de IA para que la versión espere a una persona (solo una persona)',
  'reopen.done': '{change}: la aprobación de IA está reabierta; la versión espera a una persona.',
  'reopen.aiMark': ' (aprobada por IA, una persona puede reabrirla)',
  'reopen.host':
    'Este servidor no puede reabrir una aprobación de IA desde el estudio. Pregunta a quien lo gestiona.',
};
const translator = createI18n({ catalogs: [{ en, es }] });
export const reopenT = (key: keyof typeof en, values?: Record<string, unknown>) =>
  translator.t(locale(), key, values);
