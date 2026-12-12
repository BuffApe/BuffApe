// The site extension's strings in the languages beyond English and Spanish, one file each.
import french from './fr.ts';
import japanese from './ja.ts';
import korean from './ko.ts';
import portuguese from './pt.ts';
import russian from './ru.ts';
import turkish from './tr.ts';
import chinese from './zh.ts';

export const serverLanguages: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: chinese,
  ja: japanese,
  ko: korean,
  fr: french,
  pt: portuguese,
  tr: turkish,
  ru: russian,
};
