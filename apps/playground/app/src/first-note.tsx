import type { WelcomeProps } from '@buffcore/app-shell';
import { FirstNoteView } from './screens/FirstNoteView.tsx';

/**
 * The playground's first screen after sign-up (the shell's `welcome`): either answer opens the
 * notes, where the first one is written.
 */
export function FirstNote({ name, onDone }: WelcomeProps) {
  return <FirstNoteView name={name} onWrite={onDone} onLater={onDone} />;
}
