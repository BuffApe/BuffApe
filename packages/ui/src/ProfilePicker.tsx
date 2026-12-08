import type { ColorToken } from '@buffcore/tokens';
import type { ReactNode } from 'react';
import { Text as NativeText, Pressable, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Button } from './Button.tsx';
import { useTextDir } from './direction.tsx';
import { Text } from './Text.tsx';
import { face, focusRing, type PressState, type Tone, toneTokens, usePhone } from './theme.ts';

export interface PickerProfile {
  id: string;
  /** The profile's display name, as its family wrote it. */
  name: string;
}

export interface ProfilePickerProps {
  /** The heading: "Who's using this device?" */
  title: string;
  profiles: readonly PickerProfile[];
  onPick: (id: string) => void;
  /** The gate's button, at the top end: the product names it ("Members"). */
  gateLabel: string;
  onGate: () => void;
  /**
   * The reader's language (`tr`), so each initial is capitalised its way: `ilker` → `İ`.
   * Without it, the device's own language decides.
   */
  locale?: string;
  /** The product's art above the title (its character, its logo). */
  art?: ReactNode;
  testID?: string;
}

/** Each profile gets a tone by its place, so neighbours never match. */
const TONES: readonly Tone[] = ['brand', 'info', 'success', 'attention', 'not-started'];

/** A name's first letter (a whole character, so accents and emoji stay whole), in the reader's casing. */
const initial = (name: string, locale: string | undefined) =>
  Array.from(name.trim())[0]?.toLocaleUpperCase(locale) ?? '';

/** Who's using this device: a card per profile, and the gate's door at the top. No passwords. */
export function ProfilePicker({
  title,
  profiles,
  onPick,
  gateLabel,
  onGate,
  locale,
  art,
  testID,
}: ProfilePickerProps) {
  const phone = usePhone();
  const textDir = useTextDir();
  return (
    <View testID={testID} style={styles.screen}>
      <View style={styles.bar}>
        <Button variant="ghost" size="sm" icon="lock" onPress={onGate}>
          {gateLabel}
        </Button>
      </View>
      <View style={styles.body}>
        <View style={styles.head}>
          {art}
          <Text {...textDir} variant="heading-1" align="center">
            {title}
          </Text>
        </View>
        <View style={styles.cards}>
          {profiles.map((profile, i) => {
            const tone = toneTokens(TONES[i % TONES.length]);
            return (
              <Pressable
                key={profile.id}
                role="button"
                accessibilityLabel={profile.name}
                onPress={() => onPick(profile.id)}
                style={(state) => styles.card(state as PressState, phone)}
              >
                <View style={styles.avatar(tone.tint, tone.border, phone)}>
                  <NativeText aria-hidden style={styles.letter(tone.ink)}>
                    {initial(profile.name, locale)}
                  </NativeText>
                </View>
                <NativeText style={styles.name}>{profile.name}</NativeText>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1, backgroundColor: theme.color['surface-canvas'] },
  bar: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    paddingVertical: theme.space['space-3'],
    paddingHorizontal: theme.space['space-4'],
  },
  body: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: theme.space['space-8'],
    padding: theme.space['space-6'],
  },
  head: { alignItems: 'center' as const, gap: theme.space['space-3'] },
  cards: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    justifyContent: 'center' as const,
    gap: theme.space['space-5'],
    alignSelf: 'stretch' as const,
  },
  // The design system's profile card: 176 wide, 132 on a phone.
  card: (state: PressState, phone: boolean) => ({
    width: (phone ? 132 : 176) * theme.scale,
    minHeight: theme.size.target,
    alignItems: 'center' as const,
    gap: theme.space['space-3'],
    paddingVertical: theme.space['space-5'],
    paddingHorizontal: theme.space['space-4'],
    backgroundColor:
      theme.color[
        state.pressed ? 'surface-pressed' : state.hovered ? 'surface-hover' : 'surface-page'
      ],
    // A panel: outlined or raised, as the theme's surfaces are.
    borderWidth: theme.border['border-width-panel'],
    borderColor: theme.color['border-hairline'],
    borderRadius: theme.radius['radius-panel'],
    boxShadow: theme.shadow['shadow-panel'],
    ...focusRing(theme, state.focused),
  }),
  avatar: (tint: ColorToken, border: ColorToken, phone: boolean) => {
    const side = (phone ? 64 : 88) * theme.scale;
    return {
      width: side,
      height: side,
      borderRadius: theme.radius['radius-pill'],
      borderWidth: 2,
      borderColor: theme.color[border],
      backgroundColor: theme.color[tint],
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    };
  },
  letter: (ink: ColorToken) => ({
    color: theme.color[ink],
    fontFamily: face(theme.font.display),
    fontSize: theme.fontSize['font-size-heading-1'],
    lineHeight: theme.lineHeight['line-height-heading-1'],
    fontWeight: String(theme.weight['weight-bold']) as '700',
  }),
  name: {
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.display),
    fontSize: theme.fontSize['font-size-title'],
    lineHeight: theme.lineHeight['line-height-title'],
    fontWeight: String(theme.weight['weight-bold']) as '700',
    textAlign: 'center' as const,
  },
}));
