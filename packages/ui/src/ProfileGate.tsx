import type { ReactNode } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { PinPad, type PinPadProps } from './PinPad.tsx';
import { Sheet } from './Sheet.tsx';
import { Text } from './Text.tsx';

export interface ProfileGateProps extends PinPadProps {
  open?: boolean;
  /** The gate's name, the product's ("Members only"). */
  title: string;
  /** One line under the title: what the PIN opens. */
  message?: string;
  onClose: () => void;
  closeLabel: string;
  /** Other ways through, under the keypad (e.g. "Forgot PIN?"): the product's buttons. */
  actions?: ReactNode;
}

/**
 * The profile gate: a sheet around a PinPad. The PIN is checked by the caller (on the server),
 * which sets the PinPad's state: wrong, or locked with its wait.
 */
export function ProfileGate({
  open = true,
  title,
  message,
  onClose,
  closeLabel,
  actions,
  ...pin
}: ProfileGateProps) {
  const textDir = useTextDir();
  return (
    <Sheet open={open} title={title} onClose={onClose} closeLabel={closeLabel} width={400}>
      {message ? (
        <Text {...textDir} variant="body-lg" color="text-muted">
          {message}
        </Text>
      ) : null}
      <PinPad {...pin} />
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  actions: { gap: theme.space['space-2'] },
}));
