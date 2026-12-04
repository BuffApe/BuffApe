import { createI18n } from '@buffcore/i18n';
import { mergeLocale } from './change-merge.en.ts';

export const en = {
  'worktrees.help': "List this repository's worktrees and whether each can be removed",
  'worktrees.cleanHelp':
    'Remove the worktrees that are merged into main, clean and unused; keep the rest and say why',
  'worktrees.json': 'as JSON, for tools and agents',
  'worktrees.size': 'add each worktree’s size on disk',
  'worktrees.none': 'No worktrees besides this checkout.',
  'worktrees.count': '{count, plural, one {# worktree} other {# worktrees}}',
  'worktrees.unreadable': 'The worktrees could not be read here. Run this inside a git checkout.',
  'worktrees.detached': '(no branch)',
  'worktrees.state.merged': 'merged and clean',
  'worktrees.state.removed': 'removed',
  'worktrees.state.unmerged': 'not merged',
  'worktrees.state.dirty': 'uncommitted work',
  'worktrees.state.inUse': 'in use',
  'worktrees.state.unknown': 'could not tell',
  'worktrees.cleaned':
    'Removed {removed, plural, one {# worktree} other {# worktrees}}; kept {kept}. Branches stay.',
  'worktrees.kept': 'Kept {path}: {why}',
  'worktrees.why.unmerged': 'its branch is not merged into main.',
  'worktrees.why.dirty': 'it has uncommitted work.',
  'worktrees.why.inUse': 'a studio turn or a program is using it.',
  'worktrees.why.unknown': 'its state could not be read or it could not be removed safely.',
};

const messages = createI18n({
  catalogs: [
    {
      en,
      es: {
        'worktrees.help':
          'Listar los árboles de trabajo del repositorio y si cada uno se puede quitar',
        'worktrees.cleanHelp':
          'Quitar los árboles unidos a main, limpios y sin uso; conservar el resto y decir por qué',
        'worktrees.json': 'en JSON, para herramientas y agentes',
        'worktrees.size': 'añadir lo que ocupa cada árbol en disco',
        'worktrees.none': 'No hay árboles de trabajo además de este.',
        'worktrees.count': '{count, plural, one {# árbol de trabajo} other {# árboles de trabajo}}',
        'worktrees.unreadable':
          'No se pudieron leer los árboles de trabajo aquí. Ejecútalo dentro de un repositorio git.',
        'worktrees.detached': '(sin rama)',
        'worktrees.state.merged': 'unido y limpio',
        'worktrees.state.removed': 'quitado',
        'worktrees.state.unmerged': 'sin unir',
        'worktrees.state.dirty': 'trabajo sin confirmar',
        'worktrees.state.inUse': 'en uso',
        'worktrees.state.unknown': 'no se sabe',
        'worktrees.cleaned':
          '{removed, plural, one {Se quitó # árbol} other {Se quitaron # árboles}}; se conservan {kept}. Las ramas se quedan.',
        'worktrees.kept': 'Se conserva {path}: {why}',
        'worktrees.why.unmerged': 'su rama no está unida a main.',
        'worktrees.why.dirty': 'tiene trabajo sin confirmar.',
        'worktrees.why.inUse': 'un turno del estudio o un programa lo está usando.',
        'worktrees.why.unknown': 'no se pudo leer su estado o no se pudo quitar con seguridad.',
      },
    },
  ],
});

export const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(mergeLocale(), key, values);
export const worktreesLocale = mergeLocale;
