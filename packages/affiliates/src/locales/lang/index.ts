// The affiliates server's strings in the languages beyond English and Spanish, one file each, read when
// the server starts. A translation fills its own file; a language with no strings yet is left out.
import french from './fr.ts';
import japanese from './ja.ts';
import korean from './ko.ts';
import portuguese from './pt.ts';
import russian from './ru.ts';
import turkish from './tr.ts';
import chinese from './zh.ts';

const languages: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: chinese,
  ja: japanese,
  ko: korean,
  fr: french,
  pt: portuguese,
  tr: turkish,
  ru: russian,
};

export const serverLanguages = Object.fromEntries(
  Object.entries(languages).filter(([, messages]) => Object.keys(messages).length > 0),
);
