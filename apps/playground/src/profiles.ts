import type { ProfilesConfig } from '@buffcore/modules/profiles';
import { z } from 'zod';

/**
 * The playground's managed profiles: `L-` display IDs and one setting, so the settings check has
 * something to refuse. Products define theirs (a tutoring app: avatar, talk mode, session length).
 */
export const profiles: ProfilesConfig = {
  displayPrefix: 'L',
  settingsKind: 'content',
  settings: z.object({ avatar: z.enum(['fox', 'owl', 'fish']).default('fox') }),
};
