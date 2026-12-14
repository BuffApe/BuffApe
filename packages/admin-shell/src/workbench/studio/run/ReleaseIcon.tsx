// Release's app icon: the store and the phone need one, so it is asked for here, not while the person
// chooses a look. Its colour is the look in use; Ask the agent goes to the Brand step's chat.
import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { StudioActions } from '../../app/actions.ts';
import { newChatFor } from '../../app/chat.ts';
import { brandProps } from '../../app/loop.ts';
import { useIconUpload } from '../../app/useIcon.ts';
import { AppIconCard } from '../loop/AppIconCard.tsx';
import { viewerCanBuild } from '../loop/usePlanningSave.ts';

export function ReleaseIcon({
  state,
  actions,
  iconSrc,
  onStep,
}: {
  state: StudioState;
  actions: StudioActions;
  iconSrc?: string;
  onStep?: (body: NewChat, text: string) => unknown;
}) {
  const t = useT();
  const upload = useIconUpload(viewerCanBuild(state) ? actions.uploadIcon : undefined);
  const { icon } = brandProps(state, t, state.plan?.theme);
  return (
    <AppIconCard
      name={icon?.name ?? state.product.name}
      color={icon?.color}
      src={iconSrc}
      pending={!!state.appIcon && !iconSrc}
      {...upload}
      onAskIcon={onStep && (() => onStep(newChatFor('brand'), t('studio.start.icon.request')))}
    />
  );
}
