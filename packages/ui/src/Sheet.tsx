import type { ReactNode } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { IconButton } from './Button.tsx';
import { useTextDir } from './direction.tsx';
import { useReducedMotion } from './motion.ts';
import { face, PHONE_BREAKPOINT } from './theme.ts';

export interface SheetProps {
  open?: boolean;
  /** A level-2 heading, like the TopBar's: the screen's own `heading-1` stays the page's only h1. */
  title?: string;
  onClose?: () => void;
  /** Required with `onClose`: what screen readers say for the close button and the scrim. */
  closeLabel?: string;
  /** Show the close (X) button. Without it the scrim, Esc and Android back still call `onClose`. Default `true`. */
  closeButton?: boolean;
  children?: ReactNode;
  /** Buttons at the end. */
  footer?: ReactNode;
  /** `auto`: a bottom sheet on phones, a centered dialog on wider screens. */
  placement?: 'auto' | 'dialog' | 'bottom';
  /** The dialog's width on wide screens. */
  width?: number;
}

/**
 * One dialog, named by the title. On the web React Native Web's Modal is itself a dialog (once it
 * has appeared, while it is the top one), so it takes the name and the panel is a plain view: a
 * second, unnamed dialog around the panel made screen readers say "dialog" twice. A native Modal
 * has no role, so there the panel is the dialog.
 */
const WEB = Platform.OS === 'web';

/** The one overlay: a bottom sheet on phones, a centered dialog on wider screens. */
export function Sheet({
  open = true,
  title,
  onClose,
  closeLabel = '',
  closeButton = true,
  children,
  footer,
  placement = 'auto',
  width = 480,
}: SheetProps) {
  const showClose = Boolean(onClose) && closeButton;
  const textDir = useTextDir();
  // It fades in, or under reduced motion simply appears.
  const still = useReducedMotion();
  return (
    <Modal
      visible={open}
      transparent
      animationType={still ? 'none' : 'fade'}
      onRequestClose={onClose}
      {...(WEB ? { 'aria-label': title } : {})}
    >
      <View style={styles.scrim(placement)}>
        <Pressable
          style={styles.backdrop}
          accessibilityLabel={closeLabel}
          onPress={onClose}
          disabled={!onClose}
        />
        <View
          {...(WEB
            ? {}
            : { role: 'dialog' as const, 'aria-modal': true, accessibilityLabel: title })}
          style={styles.panel(placement, width)}
        >
          {title || showClose ? (
            <View style={styles.header}>
              {title ? (
                <Text role="heading" aria-level={2} {...textDir} style={styles.title}>
                  {title}
                </Text>
              ) : null}
              {showClose && <IconButton icon="x" label={closeLabel} onPress={onClose} />}
            </View>
          ) : null}
          {children}
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create((theme, rt) => {
  const bottom = (placement: SheetProps['placement']) =>
    placement === 'bottom' || (placement === 'auto' && rt.screen.width < PHONE_BREAKPOINT);
  return {
    scrim: (placement: SheetProps['placement']) => ({
      flex: 1,
      backgroundColor: theme.color['surface-scrim'],
      justifyContent: bottom(placement) ? ('flex-end' as const) : ('center' as const),
      alignItems: 'center' as const,
      padding: bottom(placement) ? 0 : theme.space['space-6'],
    }),
    backdrop: { position: 'absolute' as const, top: 0, bottom: 0, start: 0, end: 0 },
    panel: (placement: SheetProps['placement'], width: number) => {
      const r = theme.radius['radius-overlay'];
      return {
        width: bottom(placement) ? ('100%' as const) : width,
        maxWidth: '100%' as const,
        gap: theme.space['space-4'],
        padding: theme.space['space-6'],
        paddingBottom: theme.space['space-6'] + (bottom(placement) ? rt.insets.bottom : 0),
        backgroundColor: theme.color['surface-overlay'],
        boxShadow: theme.shadow['shadow-overlay'],
        borderTopStartRadius: r,
        borderTopEndRadius: r,
        borderBottomStartRadius: bottom(placement) ? 0 : r,
        borderBottomEndRadius: bottom(placement) ? 0 : r,
      };
    },
    header: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      // With no title the close button sits at the end.
      justifyContent: 'flex-end' as const,
      gap: theme.space['space-2'],
    },
    title: {
      flex: 1,
      color: theme.color['text-strong'],
      fontFamily: face(theme.font.display),
      fontSize: theme.fontSize['font-size-title'],
      lineHeight: theme.lineHeight['line-height-title'],
      fontWeight: String(theme.weight['weight-heading']) as '700',
    },
    footer: {
      flexDirection: 'row' as const,
      justifyContent: 'flex-end' as const,
      flexWrap: 'wrap' as const,
      gap: theme.space['space-2'],
    },
  };
});
