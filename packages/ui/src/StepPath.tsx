import { Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from './Icon.tsx';
import { face, usePhone } from './theme.ts';

export interface StepPathProps {
  /** How many steps there are (a short path: 3 to 9). */
  total: number;
  /** The current step, counting from 0. `total` or more means every step is done. */
  current: number;
  /** What screen readers announce, e.g. "Step 3 of 9". */
  label: string;
  /** Short text beside the steps, e.g. "3 of 9" or "Done". Hidden on narrow screens. */
  caption?: string;
}

type StepState = 'done' | 'current' | 'upcoming';

/** Progress through a short sequence, one dot per step. Never a timer. */
export function StepPath({ total, current, label, caption }: StepPathProps) {
  const phone = usePhone();
  if (total < 1) return null;
  const steps = Array.from({ length: total }, (_, step) => step);
  const position = Math.min(Math.max(current + 1, 1), total);
  return (
    <View
      role="progressbar"
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={position}
      style={styles.path}
    >
      <View style={styles.steps}>
        {steps.map((step) => {
          const state: StepState =
            step < current ? 'done' : step === current ? 'current' : 'upcoming';
          return (
            <View key={step} style={styles.item}>
              {step > 0 && <View style={styles.link(step <= current)} />}
              <View testID={`step-${state}`} style={styles.step(state)}>
                {state === 'done' && (
                  <Icon name="check" size="sm" color="brand-on-solid" strokeWidth={3} />
                )}
                {state === 'current' && <View style={styles.dot} />}
              </View>
            </View>
          );
        })}
      </View>
      {caption && !phone ? <Text style={styles.caption}>{caption}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  path: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-3'],
  },
  steps: { flexDirection: 'row' as const, alignItems: 'center' as const, flexShrink: 0 },
  item: { flexDirection: 'row' as const, alignItems: 'center' as const },
  link: (reached: boolean) => ({
    width: theme.space['space-3'],
    height: theme.border['border-width-selected'],
    backgroundColor: theme.color[reached ? 'brand-solid' : 'border-default'],
  }),
  step: (state: StepState) => ({
    width: theme.size['icon-md'],
    height: theme.size['icon-md'],
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderRadius: theme.radius['radius-pill'],
    backgroundColor: theme.color[state === 'done' ? 'brand-solid' : 'surface-page'],
    borderWidth: state === 'done' ? 0 : theme.border['border-width-selected'],
    borderColor: theme.color[state === 'current' ? 'brand-solid' : 'border-control'],
  }),
  dot: {
    width: theme.space['space-2'],
    height: theme.space['space-2'],
    borderRadius: theme.radius['radius-pill'],
    backgroundColor: theme.color['brand-solid'],
  },
  caption: {
    flexShrink: 1,
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-label'],
    lineHeight: theme.lineHeight['line-height-label'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
  },
}));
