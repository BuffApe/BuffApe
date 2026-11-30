import { useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from './Icon.tsx';
import { OptionList } from './OptionList.tsx';
import { Sheet } from './Sheet.tsx';
import { face, focusRing, type PressState } from './theme.ts';

export interface TimeSelectProps {
  /** Names the control and titles its sheet: "Quiet hours start". */
  label: string;
  /**
   * A stored time, `HH:MM`. Outside the range or step grid it stays visible, with no sheet
   * choice selected; only choosing a time calls onChange. The control never clamps it.
   */
  value: string;
  onChange: (value: string) => void;
  /** Minutes between choices. */
  step?: number;
  /**
   * Inclusive bounds on a 24-hour clock (`HH:MM` or `H:MM`), compared in minutes.
   * Choices keep the day's step grid. A min after max offers no choices, without wrapping.
   */
  min?: string;
  max?: string;
  disabled?: boolean;
  /** What screen readers say for the sheet's close button. */
  closeLabel: string;
  locale: string;
  testID?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

const minutesOf = (value: string): number => {
  const [hours = 0, minutes = 0] = value.split(':').map(Number);
  return hours * 60 + minutes;
};

/** Every time of day `step` minutes apart, as `HH:MM`. */
export function timesOfDay(step: number): string[] {
  const times: string[] = [];
  for (let m = 0; m < 24 * 60; m += step) times.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  return times;
}

/** `20:15` in the reader's locale through Intl: `8:15 PM`, `20:15`. */
export function formatTime(value: string, locale: string): string {
  const [h = 0, m = 0] = value.split(':').map(Number);
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(1970, 0, 1, h, m)));
}

function TimeControl({
  label,
  value,
  locale,
  testID,
  disabled,
  onPress,
}: Pick<TimeSelectProps, 'label' | 'value' | 'locale' | 'testID'> & {
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      role="button"
      testID={testID}
      accessibilityLabel={`${label}, ${formatTime(value, locale)}`}
      disabled={disabled}
      aria-disabled={disabled}
      aria-haspopup="dialog"
      onPress={onPress}
      style={(state) => styles.control(state as PressState, disabled)}
    >
      <Text style={styles.value(disabled)}>{formatTime(value, locale)}</Text>
      <Icon name="chevron-down" size="sm" color={disabled ? 'text-disabled' : 'text-muted'} />
    </Pressable>
  );
}

/** Pick a time of day (quiet hours): a control showing the time, opening a sheet of times. */
export function TimeSelect({
  label,
  value,
  onChange,
  step = 15,
  min = '00:00',
  max = '23:59',
  disabled = false,
  closeLabel,
  locale,
  testID,
}: TimeSelectProps) {
  const [open, setOpen] = useState(false);
  const options = timesOfDay(step)
    .filter((id) => minutesOf(id) >= minutesOf(min) && minutesOf(id) <= minutesOf(max))
    .map((id) => ({ id, label: formatTime(id, locale) }));
  return (
    <>
      <TimeControl
        label={label}
        value={value}
        locale={locale}
        testID={testID}
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Sheet title={label} onClose={() => setOpen(false)} closeLabel={closeLabel} width={360}>
          <ScrollView style={styles.list}>
            <OptionList
              label={label}
              options={options}
              selected={value}
              onSelect={(id) => {
                setOpen(false);
                onChange(id);
              }}
            />
          </ScrollView>
        </Sheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  control: (state: PressState, disabled: boolean) => ({
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    alignSelf: 'flex-start' as const,
    gap: theme.space['space-2'],
    minHeight: Math.max(theme.size['control-md'], theme.size.target),
    paddingHorizontal: theme.space['space-3'],
    borderRadius: theme.radius['radius-control'],
    borderWidth: theme.border['border-width-control'],
    borderColor: theme.color['border-control'],
    backgroundColor:
      theme.color[
        disabled
          ? 'surface-sunken'
          : state.pressed
            ? 'surface-pressed'
            : state.hovered
              ? 'surface-hover'
              : 'surface-page'
      ],
    ...focusRing(theme, state.focused),
  }),
  value: (disabled: boolean) => ({
    color: theme.color[disabled ? 'text-disabled' : 'text-strong'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body'],
    lineHeight: theme.lineHeight['line-height-body'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
    fontVariant: ['tabular-nums' as const],
  }),
  // A day of times scrolls inside the sheet, which stays on screen.
  list: { maxHeight: theme.size['control-lg'] * 7 },
}));
