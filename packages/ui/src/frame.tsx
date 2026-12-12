import type { NumberToken } from '@buffcore/tokens';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';
import { ScrollView, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { face, PHONE_BREAKPOINT, type Tone, toneTokens, usePhone } from './theme.ts';

/** A spacing token, e.g. `space-6`. */
type Space = NumberToken<'space'>;

const TransparentPageContext = createContext<(() => () => void) | null>(null);

export interface AppFrameProps {
  topBar?: ReactNode;
  /** A Banner under the TopBar, for the whole page. */
  banner?: ReactNode;
  /** A side navigation, at the start. */
  nav?: ReactNode;
  /** The Page. */
  children: ReactNode;
  /** Details or help beside the Page; on phones a strip above the ActionBar. */
  margin?: ReactNode;
  marginCollapsed?: boolean;
  actionBar?: ReactNode;
  /** Defaults to the window: portrait below 600 points wide. */
  layout?: 'landscape' | 'portrait';
}

/** The frame every app screen uses: Top bar, Page, Margin, Action bar. */
export function AppFrame({
  topBar,
  banner,
  nav,
  children,
  margin,
  marginCollapsed = false,
  actionBar,
  layout,
}: AppFrameProps) {
  const phone = usePhone();
  const portrait = (layout ?? (phone ? 'portrait' : 'landscape')) === 'portrait';
  const showMargin = Boolean(margin) && !marginCollapsed;
  const [transparentPages, setTransparentPages] = useState(0);
  const registerTransparentPage = useCallback(() => {
    setTransparentPages((count) => count + 1);
    return () => setTransparentPages((count) => count - 1);
  }, []);
  return (
    <TransparentPageContext.Provider value={registerTransparentPage}>
      <View style={styles.frame}>
        <View style={styles.top}>
          {topBar}
          {banner}
        </View>
        <View style={styles.body}>
          {nav}
          <View style={styles.column}>
            <ScrollView
              role="main"
              style={styles.main(transparentPages > 0)}
              contentContainerStyle={styles.mainContent}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
            <View style={styles.bottom}>
              {showMargin && portrait && <View style={styles.strip}>{margin}</View>}
              {actionBar}
            </View>
          </View>
          {showMargin && !portrait && (
            <ScrollView role="complementary" style={styles.margin}>
              {margin}
            </ScrollView>
          )}
        </View>
      </View>
    </TransparentPageContext.Provider>
  );
}

const WIDTHS = { narrow: 600, reading: 'width-page', wide: 'width-wide' } as const;

/** The Page's spacing per density: top and bottom, the side gutter (wide screens, phones), the gap. */
const DENSITY = {
  comfortable: { vertical: 'space-8', gutter: 'space-6', phoneGutter: 'space-4', gap: 'space-6' },
  compact: { vertical: 'space-4', gutter: 'space-4', phoneGutter: 'space-3', gap: 'space-4' },
} as const;

export interface PageProps {
  /** narrow 600, reading (the theme's page width), wide, or full. */
  width?: 'narrow' | 'reading' | 'wide' | 'full';
  align?: 'top' | 'center';
  /** Space between the Page's blocks. Defaults to the density's gap. */
  gap?: Space;
  /** How much air the Page has: `comfortable` (the default) or `compact` for dense screens. */
  density?: keyof typeof DENSITY;
  /** Show the canvas in the nearest AppFrame while this Page is mounted. */
  transparent?: boolean;
  children: ReactNode;
}

/** One idea or section, centered in a readable column. Lay out blocks with `gap`. */
export function Page({
  width = 'reading',
  align = 'top',
  gap,
  density = 'comfortable',
  transparent = false,
  children,
}: PageProps) {
  const registerTransparentPage = useContext(TransparentPageContext);
  useLayoutEffect(() => {
    if (transparent) return registerTransparentPage?.();
  }, [transparent, registerTransparentPage]);

  return (
    <View style={styles.page(align, density)}>
      <View style={styles.pageInner(width, gap ?? DENSITY[density].gap)}>{children}</View>
    </View>
  );
}

export interface ActionBarProps {
  /** Secondary actions, at the start. */
  secondary?: ReactNode;
  /** The one primary action, at the end. */
  primary?: ReactNode;
  /** Put the primary action on its own full-width row. */
  fullWidth?: boolean;
  /**
   * A short status in the middle (e.g. "Saved"). Words are announced as a polite status; a node
   * is the product's own and announces itself if it should (e.g. a feedback that is a status).
   */
  status?: ReactNode;
  /** Tints the bar to give the status a meaning; the status also says it in words. */
  tone?: Tone;
}

/**
 * Secondary actions at the start, a status in the middle, the one primary action at the end.
 * Screen readers hear the status once: only status words are a live region, never the bar, so a
 * product's own status inside it (a feedback that is `role="status"`) is not announced twice.
 */
export function ActionBar({ secondary, primary, status, tone, fullWidth }: ActionBarProps) {
  const textDir = useTextDir();
  const fill = fullWidth && Boolean(primary);
  return (
    <View style={styles.actionBar(tone)}>
      {secondary ? <View style={styles.row}>{secondary}</View> : null}
      {(!fill || status != null) && (
        <View style={styles.status}>
          {typeof status === 'string' ? (
            <Text role="status" aria-live="polite" {...textDir} style={styles.statusText(tone)}>
              {status}
            </Text>
          ) : (
            status
          )}
        </View>
      )}
      {primary ? <View style={fill ? styles.fullPrimary : styles.endRow}>{primary}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme, rt) => ({
  frame: { flex: 1, backgroundColor: theme.color['surface-canvas'] },
  top: { paddingTop: rt.insets.top, backgroundColor: theme.color['surface-page'] },
  body: { flex: 1, flexDirection: 'row' as const, minHeight: 0 },
  column: { flex: 1, minWidth: 0 },
  main: (clear: boolean) => ({
    flex: 1,
    backgroundColor: clear ? 'transparent' : theme.color['surface-page'],
  }),
  mainContent: { flexGrow: 1 },
  bottom: { paddingBottom: rt.insets.bottom, backgroundColor: theme.color['surface-page'] },
  strip: {
    borderTopWidth: theme.border['border-width-hairline'],
    borderTopColor: theme.color['border-hairline'],
    backgroundColor: theme.color['surface-panel'],
  },
  margin: {
    width: theme.size['width-margin'],
    flexGrow: 0,
    borderStartWidth: theme.border['border-width-hairline'],
    borderStartColor: theme.color['border-hairline'],
    backgroundColor: theme.color['surface-panel'],
  },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
  },
  page: (align: 'top' | 'center', density: keyof typeof DENSITY) => ({
    flexGrow: 1,
    justifyContent: align === 'center' ? ('center' as const) : ('flex-start' as const),
    paddingVertical: theme.space[DENSITY[density].vertical],
    paddingHorizontal:
      theme.space[DENSITY[density][rt.screen.width < PHONE_BREAKPOINT ? 'phoneGutter' : 'gutter']],
  }),
  pageInner: (width: NonNullable<PageProps['width']>, gap: Space) => {
    const max = width === 'full' ? undefined : WIDTHS[width];
    return {
      width: '100%' as const,
      alignSelf: 'center' as const,
      gap: theme.space[gap],
      ...(max === undefined ? {} : { maxWidth: typeof max === 'number' ? max : theme.size[max] }),
    };
  },
  actionBar: (tone: Tone | undefined) => ({
    flexDirection: 'row' as const,
    // Long words (a translation) wrap the primary onto its own line instead of past the edge.
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-3'],
    minHeight: theme.size['height-action-bar'],
    paddingVertical: theme.space['space-3'],
    paddingHorizontal: theme.space[rt.screen.width < PHONE_BREAKPOINT ? 'space-4' : 'space-6'],
    backgroundColor: theme.color[tone ? toneTokens(tone).tint : 'surface-page'],
    borderTopWidth: theme.border['border-width-hairline'],
    borderTopColor: theme.color[tone ? toneTokens(tone).border : 'border-hairline'],
  }),
  fullPrimary: { width: '100%' as const },
  /** The primary at the end, also when long words wrap it onto its own line. */
  endRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
    marginStart: 'auto' as const,
  },
  status: { flex: 1, minWidth: 0 },
  statusText: (tone: Tone | undefined) => ({
    color: theme.color[tone ? toneTokens(tone).ink : 'text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body-sm'],
    lineHeight: theme.lineHeight['line-height-body-sm'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
  }),
}));
