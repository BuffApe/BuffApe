import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import { createContext, createElement, useContext } from 'react';
import en from './content-p3.en.ts';
import es from './content-p3.es.json' with { type: 'json' };
import ar from './content-p3-words-ar.ts';

/** Draft P3's words, kept beside its scenes until the studio's Content place is built (CT14). */
const words = createI18n({ catalogs: [{ en, es, ar }], pseudo: true });

/** A right-to-left scene's own language (`ar`), set once by the frame. */
export const OwnLanguage = createContext<string | undefined>(undefined);

/** A pseudo-locale wins, so the snapshot's check still finds text that skipped `t()`. */
export function useP3T() {
  const { locale } = useLocale();
  const own = useContext(OwnLanguage);
  const language = own && !locale.includes('-X') ? own : locale;
  return (key: string, values?: Record<string, unknown>) => words.t(language, key, values);
}

const MARK = '\u2063';

/**
 * A message with data in it (a piece's name, a default value): the message is translated and each
 * value is put in where its placeholder stands, marked as data, so a pseudo-locale still checks it.
 */
export function useP3Tx() {
  const t = useP3T();
  return (key: string, data: Record<string, string>, plain: Record<string, unknown> = {}) => {
    const marks = Object.fromEntries(Object.keys(data).map((k) => [k, `${MARK}${k}${MARK}`]));
    const parts = t(key, { ...plain, ...marks }).split(MARK);
    return createElement(
      'span',
      null,
      ...parts.map((part, i) =>
        i % 2 ? createElement('span', { key: i, translate: 'no' }, data[part]) : part,
      ),
    );
  };
}
