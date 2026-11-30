import { Pressable, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { face, focusRing, type PressState } from './theme.ts';

export interface NotificationItem {
  id: string;
  /** The title and body as they were sent. */
  title: string;
  body?: string;
  /** When it was sent (epoch milliseconds). */
  at: number;
  read: boolean;
  icon?: IconName;
}

export interface NotificationListProps {
  items: readonly NotificationItem[];
  /** Opens one (and the caller marks it read). Without it the rows are plain. */
  onOpen?: (id: string) => void;
  /** Shown when there are none. */
  empty: string;
  /** What screen readers say for an unread one's dot: "Unread". */
  unreadLabel: string;
  locale: string;
  /** The time to say "5 minutes ago" from; defaults to now. */
  now?: number;
  testID?: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** When, through Intl: "now", "5 minutes ago", "yesterday", then the date. */
export function formatWhen(at: number, now: number, locale: string): string {
  const ago = Math.max(0, now - at);
  if (ago >= 7 * DAY) return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(at);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (ago >= DAY) return rtf.format(-Math.floor(ago / DAY), 'day');
  if (ago >= HOUR) return rtf.format(-Math.floor(ago / HOUR), 'hour');
  if (ago >= MINUTE) return rtf.format(-Math.floor(ago / MINUTE), 'minute');
  return rtf.format(0, 'second');
}

/** The in-app list, newest first as given. Unread ones carry a dot and a bolder title. */
export function NotificationList({
  items,
  onOpen,
  empty,
  unreadLabel,
  locale,
  now = Date.now(),
  testID,
}: NotificationListProps) {
  const textDir = useTextDir();
  if (items.length === 0) {
    return (
      <View testID={testID} style={styles.empty}>
        <Icon name="bell" color="text-muted" />
        <Text {...textDir} style={styles.emptyText}>
          {empty}
        </Text>
      </View>
    );
  }
  return (
    <View testID={testID} role="list">
      {items.map((item, i) => {
        const when = formatWhen(item.at, now, locale);
        const content = (
          <>
            <Icon name={item.icon ?? 'bell'} color={item.read ? 'text-muted' : 'brand-ink'} />
            <View style={styles.text}>
              <Text {...textDir} style={styles.title(item.read)}>
                {item.title}
              </Text>
              {item.body ? (
                <Text {...textDir} style={styles.body}>
                  {item.body}
                </Text>
              ) : null}
              <Text {...textDir} style={styles.when}>
                {when}
              </Text>
            </View>
            {item.read ? null : (
              <View role="img" accessibilityLabel={unreadLabel} style={styles.dot} />
            )}
          </>
        );
        return (
          <View key={item.id} role="listitem">
            {onOpen ? (
              <Pressable
                role="button"
                onPress={() => onOpen(item.id)}
                style={(state) => styles.row(i === 0, state as PressState)}
              >
                {content}
              </Pressable>
            ) : (
              <View style={styles.row(i === 0, { pressed: false })}>{content}</View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  empty: {
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
    paddingVertical: theme.space['space-8'],
  },
  emptyText: {
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body'],
    lineHeight: theme.lineHeight['line-height-body'],
    textAlign: 'center' as const,
  },
  row: (first: boolean, state: PressState) => ({
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: theme.space['space-3'],
    minHeight: theme.size.target,
    paddingVertical: theme.space['space-3'],
    borderTopWidth: first ? 0 : theme.border['border-width-hairline'],
    borderTopColor: theme.color['border-hairline'],
    backgroundColor: state.pressed
      ? theme.color['surface-pressed']
      : state.hovered
        ? theme.color['surface-hover']
        : 'transparent',
    ...focusRing(theme, state.focused),
  }),
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: (read: boolean) => ({
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body'],
    lineHeight: theme.lineHeight['line-height-body'],
    fontWeight: String(theme.weight[read ? 'weight-regular' : 'weight-semibold']) as '600',
  }),
  body: {
    color: theme.color['text-body'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body-sm'],
    lineHeight: theme.lineHeight['line-height-body-sm'],
  },
  when: {
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-caption'],
    lineHeight: theme.lineHeight['line-height-caption'],
  },
  // The unread mark: a brand dot (the OptionList radio's 10).
  dot: {
    width: 10,
    height: 10,
    marginTop: theme.space['space-2'],
    borderRadius: theme.radius['radius-pill'],
    backgroundColor: theme.color['brand-solid'],
  },
}));
