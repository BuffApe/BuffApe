// S11's prototype (the nine languages): one language select in the console's account menu (it sets
// the member's locale) and the same select in the studio's settings, each language in its own name,
// the current one chosen. The real views with sample props; nothing is wired. Added in `scenes.ts`.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { owner } from './data/operators-v073.ts';

const menu = { ...owner, pages: 'on', alerts: { urgent: true, digest: false } } as const;
const frames = [
  ['admin', ''],
  ['phone', '-phone'],
] as const;

export const languagePickerScenes: SceneInput<{ admin: typeof admin }>[] = frames.flatMap(
  ([frame, suffix]) => [
    ...(['en', 'ja'] as const).map((language) => ({
      key: `language-menu-${language}${suffix}`,
      title: `Language · the account menu, ${language} chosen${suffix ? ' · phone' : ''}`,
      surface: 'admin' as const,
      group: 'Languages',
      view: 'OperatorMenuScene' as const,
      frame,
      props: { ...menu, language },
    })),
    ...(['en', 'ru'] as const).map((language) => ({
      key: `language-studio-${language}${suffix}`,
      title: `Language · the studio's settings, ${language} chosen${suffix ? ' · phone' : ''}`,
      surface: 'admin' as const,
      group: 'Languages',
      view: 'StudioPolish' as const,
      frame,
      props: { look: 'settings' as const, language },
    })),
  ],
);
