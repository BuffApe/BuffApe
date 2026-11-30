/**
 * The prototype's controls: the states to start from, the journeys to play and the look (display,
 * language, text size), beside the app and never part of it. The panel is a column at 1,000 pixels
 * and wider and a drawer below that (PROTOTYPE.md, PROCESS.md stage 4).
 */
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Button, IconButton, Text } from '@buffcore/ui';
import { Fragment } from 'react';
import { ScrollView, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { JourneyCard } from './home-journey-card.tsx';
import type {
  PrototypeHomeState,
  PrototypeJourney,
  PrototypeLook,
  PrototypePlay,
} from './home-types.ts';

/** The look's own choices, beside the theme's modes. */
export const LOOK_MODES = ['system', 'light', 'dark', 'contrast'] as const;
/** The text scales the panel offers: as designed, and two a person may need. */
export const LOOK_SCALES = [1, 1.15, 1.3] as const;

export interface HomePanelProps<State extends string, Screen extends string, Action> {
  states: readonly PrototypeHomeState<State>[];
  journeys: readonly PrototypeJourney<State, Screen, Action>[];
  /** The state last started from; a journey's base while it plays. */
  started: State;
  /** The journey playing and its step. */
  play: PrototypePlay | null;
  look: PrototypeLook;
  locales: readonly string[];
  onStartState: (state: State) => void;
  onStartJourney: (key: string) => void;
  onNext: () => void;
  onBack: () => void;
  onTakeOver: () => void;
  onReset: () => void;
  onLook: (change: Partial<PrototypeLook>) => void;
  /** The drawer's close button; none in the column. */
  onClose?: () => void;
}

/** A language's name in the reader's language, e.g. "Spanish" in English and "español" in Spanish. */
function languageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    return code;
  }
}

function Row({
  title,
  options,
  value,
  onPick,
}: {
  title: string;
  options: readonly { key: string; label: string }[];
  value: string;
  onPick: (key: string) => void;
}) {
  return (
    <View style={styles.section}>
      <Text variant="label">{title}</Text>
      <View style={styles.row}>
        {options.map((option) => (
          <Button
            key={option.key}
            size="sm"
            variant={option.key === value ? 'tonal' : 'ghost'}
            aria-pressed={option.key === value}
            onPress={() => onPick(option.key)}
          >
            {option.label}
          </Button>
        ))}
      </View>
    </View>
  );
}

/** The panel's content: a column on the side, or the drawer's card. */
export function HomePanel<State extends string, Screen extends string, Action>({
  states,
  journeys,
  started,
  play,
  look,
  locales,
  onStartState,
  onStartJourney,
  onNext,
  onBack,
  onTakeOver,
  onReset,
  onLook,
  onClose,
}: HomePanelProps<State, Screen, Action>) {
  const t = useT();
  const { locale } = useLocale();
  const stateName = (key: State) => {
    const state = states.find((candidate) => candidate.key === key);
    return state ? t(state.label) : key;
  };
  // The states by group, in the order the product lists them.
  const groups = new Map<string | undefined, PrototypeHomeState<State>[]>();
  for (const state of states) {
    const group = groups.get(state.group);
    if (group) group.push(state);
    else groups.set(state.group, [state]);
  }
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      role="complementary"
      aria-label={t('shell.prototype.title')}
    >
      <View style={styles.titleRow}>
        <View style={styles.grow}>
          <Text variant="label">{t('shell.prototype.title')}</Text>
        </View>
        {onClose ? (
          <IconButton
            icon="panel-right-close"
            label={t('shell.prototype.close')}
            onPress={onClose}
          />
        ) : null}
      </View>
      <Text variant="caption" color="text-muted">
        {t('shell.prototype.note')}
      </Text>
      <Text variant="label">{t('shell.prototype.look')}</Text>
      <Row
        title={t('shell.settings.display')}
        options={LOOK_MODES.map((mode) => ({
          key: mode,
          label: t(`shell.settings.mode.${mode}`),
        }))}
        value={look.mode}
        onPick={(mode) => onLook({ mode })}
      />
      <Row
        title={t('shell.settings.language')}
        options={locales.map((code) => ({ key: code, label: languageName(code, code) }))}
        value={look.locale}
        onPick={(next) => onLook({ locale: next })}
      />
      <Row
        title={t('shell.prototype.textSize')}
        options={LOOK_SCALES.map((scale) => ({
          key: String(scale),
          label: formatNumber(locale, scale, { style: 'percent' }),
        }))}
        value={String(look.scale)}
        onPick={(scale) => onLook({ scale: Number(scale) })}
      />
      <Text variant="label">{t('shell.prototype.journeys')}</Text>
      {journeys.map((journey) => (
        <JourneyCard
          key={journey.key}
          journey={journey}
          play={play}
          stateName={stateName(journey.base)}
          onStart={onStartJourney}
          onNext={onNext}
          onBack={onBack}
          onTakeOver={onTakeOver}
        />
      ))}
      <View style={styles.titleRow}>
        <View style={styles.grow}>
          <Text variant="label">{t('shell.prototype.start')}</Text>
        </View>
        <IconButton
          icon="rotate-ccw"
          label={t('shell.prototype.reset')}
          onPress={onReset}
          size="sm"
        />
      </View>
      {[...groups].map(([group, items]) => (
        <Fragment key={group ?? 'all'}>
          {group ? <Text variant="label">{t(group)}</Text> : null}
          <View style={styles.states}>
            {items.map((state) => (
              <View key={state.key} style={styles.stateCell}>
                <Button
                  size="sm"
                  fullWidth
                  variant={state.key === started ? 'tonal' : 'ghost'}
                  aria-pressed={state.key === started}
                  onPress={() => onStartState(state.key)}
                >
                  {t(state.label)}
                </Button>
              </View>
            ))}
          </View>
        </Fragment>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  content: { gap: theme.space['space-2'], padding: theme.space['space-3'] },
  titleRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
  },
  grow: { flex: 1, minWidth: 0 },
  section: { gap: theme.space['space-1'] },
  row: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-1'],
  },
  states: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: theme.space['space-1'],
  },
  stateCell: { width: '48%' },
}));
