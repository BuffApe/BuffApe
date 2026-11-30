import { useShell } from '@buffcore/app-shell';
import { startLiveSession } from '@buffcore/sdk';
import { useEffect, useRef, useState } from 'react';
import {
  startTitles,
  TITLES_PATH,
  titleDone,
  titlePiece,
} from '../../../src/modules/notes/contract.ts';
import type { SuggestTitleProps } from '../screens/SuggestTitleView.tsx';
import { createSuggestTitle, type SuggestTitle, type SuggestTitleShown } from './suggest-title.ts';

/**
 * "Suggest a title" for the Notes screen: no session starts until the first press, and the button
 * waits for something typed.
 */
export function useSuggestTitle(draft: string): SuggestTitleProps {
  const { api } = useShell();
  const [shown, setShown] = useState<SuggestTitleShown>({ state: 'idle' });
  const control = useRef<SuggestTitle | undefined>(undefined);
  if (!control.current) {
    control.current = createSuggestTitle({
      onChange: setShown,
      live: ({ onMessage, onState }) =>
        startLiveSession({
          api,
          start: () => api.call(startTitles, {}),
          path: TITLES_PATH,
          receives: [titlePiece, titleDone],
          onMessage,
          onState,
        }),
    });
  }
  useEffect(() => () => control.current?.dispose(), []);
  return {
    ...shown,
    disabled: shown.state === 'idle' && !draft.trim(),
    onPress: () => control.current?.press(draft),
  };
}
