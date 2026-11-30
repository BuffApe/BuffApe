import { createContext, type ReactNode, useContext } from 'react';
import { Platform } from 'react-native';

const Direction = createContext<'ltr' | 'rtl'>('ltr');

/** The reading direction, so icons that point a way (back, next) mirror right-to-left. */
export function DirectionProvider({ dir, children }: { dir: 'ltr' | 'rtl'; children: ReactNode }) {
  return <Direction.Provider value={dir}>{children}</Direction.Provider>;
}

export const useDirection = () => useContext(Direction);

/**
 * Props for interface text (a title, a label, help). On the web a Text guesses its own direction
 * from its first letter (`dir="auto"`), so Latin words in a mirrored layout would stay at the left.
 * Spread this onto chrome text to give it the layout direction. Leave user content alone: it
 * keeps the guess.
 */
export function useTextDir(): { dir?: 'ltr' | 'rtl' } {
  const dir = useDirection();
  return Platform.OS === 'web' ? { dir } : {};
}
