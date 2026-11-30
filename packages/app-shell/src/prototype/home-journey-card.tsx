// One journey in the prototype panel: its name, Play, and while it runs its step and the way on,
// back and out. A part of the panel, not the app (PROTOTYPE.md).
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Button, Text } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { PrototypeJourney, PrototypePlay, PrototypeStep } from './home-types.ts';

export function JourneyCard<State extends string, Screen extends string, Action>({
  journey,
  play,
  stateName,
  onStart,
  onNext,
  onBack,
  onTakeOver,
}: {
  journey: PrototypeJourney<State, Screen, Action>;
  play: PrototypePlay | null;
  stateName: string;
  onStart: (key: string) => void;
  onNext: () => void;
  onBack: () => void;
  onTakeOver: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const active = play?.key === journey.key;
  const step: PrototypeStep<Screen, Action> | undefined = active
    ? journey.steps[play.step]
    : undefined;
  return (
    <View style={styles.journey}>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text variant="label">{t(journey.title)}</Text>
        </View>
        {active ? null : (
          <Button size="sm" variant="secondary" onPress={() => onStart(journey.key)}>
            {t('shell.prototype.play')}
          </Button>
        )}
      </View>
      {active && step && play ? (
        <>
          <Text variant="caption" color="text-muted">
            {t('shell.prototype.step', {
              step: formatNumber(locale, play.step + 1),
              total: formatNumber(locale, journey.steps.length),
            })}
          </Text>
          <Text variant="body-sm">{t(step.caption)}</Text>
          <View style={styles.buttons}>
            <Button
              size="sm"
              variant="secondary"
              icon="chevron-left"
              disabled={play.step === 0}
              onPress={onBack}
            >
              {t('shell.prototype.back')}
            </Button>
            <Button
              size="sm"
              icon="chevron-right"
              disabled={play.step === journey.steps.length - 1}
              onPress={onNext}
            >
              {t('shell.prototype.next')}
            </Button>
          </View>
          <Button size="sm" variant="ghost" onPress={onTakeOver}>
            {t('shell.prototype.takeOver')}
          </Button>
        </>
      ) : (
        <Text variant="caption" color="text-muted">
          {t('shell.prototype.from', { state: stateName })}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  journey: {
    gap: theme.space['space-1'],
    paddingBlockStart: theme.space['space-2'],
    borderBlockStartWidth: theme.border['border-width-hairline'],
    borderBlockStartColor: theme.color['border-control'],
    borderStyle: 'dashed',
  },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
  },
  grow: { flex: 1, minWidth: 0 },
  buttons: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-1'],
  },
}));
