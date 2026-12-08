// The language select's choices, for the console's account menu and the studio's settings: the nine
// languages in the order the README's bar lists them, each in its own name.
import { CONSOLE_LANGUAGES, personLanguage } from '@buffcore/i18n';
import type { SelectOption } from './Select.tsx';

/** A person's language and setting it: the view shows the choice, the caller saves it. */
export interface LanguageChoice {
  /** Their language now, any code (`zh-CN`, `fr-CA`): the select marks its base language. */
  value: string;
  onChange: (code: string) => void;
}

/** A language in its own name, capitalised as a menu shows it: `es` → `Español`, `ja` → `日本語`. */
export function ownLanguageName(code: string): string {
  const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
}

/** The nine languages as select options, English first. */
export function languageOptions(): SelectOption[] {
  return CONSOLE_LANGUAGES.map((code) => ({ value: code, label: ownLanguageName(code) }));
}

/** The option a person's language marks: its base file's code, English when it is not one of the nine. */
export const chosenLanguage = (value: string) => personLanguage(value);
