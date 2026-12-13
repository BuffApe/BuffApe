import { describe, expect, it } from 'vitest';
import { blockedValues } from './commands/prototype/final-approval-grant.ts';
import { t } from './commands/prototype/messages.ts';
import { codeReferences, fileKind, references } from './commands/prototype/milestone-references.ts';
import { withoutComments } from './commands/prototype/milestone-tokens.ts';

/** The module specifiers R2 reads in `text`, or why it refuses the file. */
const specs = (text: string, jsx = false) => {
  const found = codeReferences(text, jsx);
  return typeof found === 'string' ? found : found.map(([, spec]) => spec);
};

describe('R2 finds imports with a tokenizer, not a pattern', () => {
  it.each<[string, string, boolean, unknown]>([
    [
      'a commented-out import and export are ignored',
      "// import a from './gone.ts';\n/* export * from '../Gone.tsx'; */\nexport const x = 1;\n",
      false,
      [],
    ],
    [
      "an import string holding '//' still counts",
      "import a from './dir//a.ts';\nconst s = '// /*';\nimport('./b.ts');\n",
      false,
      ['./dir//a.ts', './b.ts'],
    ],
    [
      "a template's '//' and its hole",
      `const u = \`http://\${host('//')}/x\`;\nimport('./c.ts');\n`,
      false,
      ['./c.ts'],
    ],
    [
      "a regular expression's '//' and '/*'",
      "const r = /\\/\\//;\nconst q = /[/*]/g;\nrequire('./d.cjs');\n",
      false,
      ['./d.cjs'],
    ],
    [
      "a regular expression after an if's ')' reads on: its '//' is no comment",
      "if (ok) / x; // require('./g.cjs');\n",
      false,
      ['./g.cjs'],
    ],
    [
      "a division after a call's ')' leaves the comment a comment",
      "const half = (a + b) / 2; // require('./gone.cjs')\n",
      false,
      [],
    ],
    [
      "JSX text's '//' is no comment",
      "const a = <p>see http://x /* not */</p>; import('./f.ts');\n",
      true,
      ['./f.ts'],
    ],
    [
      'JSX braces hold code and its comments',
      "const a = <View title=\"//\">{/* import('./gone.ts') */}{import('./h.ts')}</View>;\n",
      true,
      ['./h.ts'],
    ],
    ['a hashbang line', "#!/usr/bin/env node\nimport './i.ts';\n", false, ['./i.ts']],
  ])('%s', (_name, text, jsx, expected) => expect(specs(text, jsx)).toEqual(expected));

  it.each<[string, string, boolean]>([
    ['an unterminated string', "const s = 'abc;\nimport './a.ts';\n", false],
    ['an unterminated comment', "/* import './a.ts';\n", false],
    ['an unterminated template', 'const s = `abc\n', false],
    ['a stray parenthesis', 'f(a));\n', false],
    ['a regular expression after a block', "if (a) {}\n/x/.test(b) // require('./a.cjs')\n", false],
    ['a slash after ++', 'a++ / 2;\n', false],
    ['a backslash outside a string', 'const \\u0061 = 1;\n', false],
    [
      'a generic arrow that would read as JSX',
      'const f = <T extends unknown>(x: T) => x; const s = "{/*"; require(\'./h.cjs\'); "*/}</T>" // "\n',
      true,
    ],
    ['a generic with a comma', 'const f = <T,>(x: T) => x;\n', true],
    ['an unclosed element', 'const a = <View>text;\n', true],
  ])('%s is refused', (_name, text, jsx) => {
    expect(withoutComments(text, jsx)).toBeUndefined();
    expect(codeReferences(text, jsx)).toBe('unread');
  });

  it('blanks comments in place, keeping line breaks and offsets', () => {
    const text = 'a; // one\n/* two\nthree */ b;\n';
    const blank = withoutComments(text, false) as string;
    expect(blank).toHaveLength(text.length);
    expect(blank).toBe(`a; ${' '.repeat(6)}\n${' '.repeat(6)}\n${' '.repeat(8)} b;\n`);
  });

  it('a TypeScript generic call or a comparison is no JSX', () => {
    const text =
      "const s = useState<string>('');\nconst ok = a < b && c > d; // x\nimport('./j.ts');\n";
    expect(specs(text, true)).toEqual(['./j.ts']);
  });
});

/** Code after a `/` that hides `evil` in a comment unless the `/` is read rightly. */
const hidden = (name: string, member = 'this.') =>
  `class A { #${name} = 1; m() { return ${member}#${name} / 2; const s = "/"; const x = "/*"; import('../apps/api/src/evil.ts'); const y = "*/"; // "\n} }\n`;
const STARTS = 'return typeof instanceof in new delete void throw case do else extends default';

describe('the forms a check found: each is read rightly or refused', () => {
  it.each(STARTS.split(' '))('a private name #%s is a name: the "/" after it divides', (name) => {
    expect(specs(hidden(name))).toEqual(['../apps/api/src/evil.ts']);
  });

  it('and so after an optional member', () => {
    expect(specs(hidden('return', 'this?.'))).toEqual(['../apps/api/src/evil.ts']);
  });

  it.each<[string, string, boolean]>([
    [
      'a "-->" line comment',
      "const a = 1\n--> /*\nrequire('../apps/api/src/evil.cjs') // */\n",
      true,
    ],
    ['a "<!--" comment', "const a = 1 <!-- /*\nrequire('../apps/api/src/evil.cjs') // */\n", true],
    ['a "<!--" comment in TypeScript', "const a = 1 <!-- /*\nimport('../evil.ts') // */\n", false],
  ])('an HTML-like comment (%s) is refused', (_name, text, jsx) => {
    expect(codeReferences(text, jsx)).toBe('unread');
  });

  it("a page's script with an HTML-like comment is refused", () => {
    const page = '<html><script>\nx = 1\n--> /*\nimport("../evil.js") // */\n</script></html>\n';
    expect(references('page', page, 'apps/admin/index.html')).toBe('unread');
  });

  it('a byte order mark before a hashbang: the hashbang line is a comment', () => {
    const text = '\ufeff#!/usr/bin/env node /*\nimport x from "../apps/api/src/evil.cjs"; // */\n';
    expect(specs(text)).toEqual(['../apps/api/src/evil.cjs']);
  });

  it.each<[string, string, unknown]>([
    ['import"x"', 'import"../evil.ts";\n', ['../evil.ts']],
    ["import'x'", "import'../evil.ts';\n", ['../evil.ts']],
    ['require?.(\u2026)', "const a = 1;\nrequire?.('../evil.cjs');\n", 'unread'],
    ['require!(\u2026)', "const a = 1;\nrequire!('../evil.cjs');\n", 'unread'],
    ['require<T>(\u2026)', "const a = 1;\nrequire<any>('../evil.cjs');\n", 'unread'],
    ['require as a value', 'const load = require;\n', 'unread'],
    ['require as a key', 'const o = { require: 1 };\n', 'unread'],
    ['import?.(\u2026)', "import?.('../evil.ts');\n", 'unread'],
    ['a decorator that requires', "@require('../evil.cjs') class A {}\n", ['../evil.cjs']],
    ['a require after a minus', "const a = b-require('../evil.cjs');\n", ['../evil.cjs']],
    ['a string that names one', "const s = 'require ../evil.cjs or import it';\n", []],
    [
      "a string's own require is no binding",
      "const s = 'let require';\nrequire(name);\n",
      'unread',
    ],
  ])('%s', (_name, text, expected) => expect(specs(text)).toEqual(expected));
});

/** A line a real parser reads as a regular expression, then an import, when a statement ended. */
const LINE = `/'/.test(s); import("../apps/api/src/evil.mjs"); t = "'"; // "\n`;

describe('a "/" or "<" that starts a line after a name', () => {
  it.each<[string, string, boolean]>([
    ['a declaration with no value', `let s = "", t\nlet u\n${LINE}`, false],
    ['debugger', `let s = "", t\ndebugger\n${LINE}`, false],
    ['break', `for (;;) {\n  break\n  ${LINE}}\n`, false],
    ['continue', `for (;;) {\n  continue\n  ${LINE}}\n`, false],
    ['a type annotation', `let s = "", t: string\n${LINE}`, false],
    ['a type alias', `let s = "", t\ntype T = string\n${LINE}`, false],
    ['a block comment with a line break', `let s = "", t\nlet u /*\n*/ ${LINE}`, false],
    ['JSX after debugger', `debugger\n<p>don't</p>; import("../evil.ts"); t = "'"; // "\n`, true],
  ])('after %s is refused, not read as a division', (_name, text, jsx) => {
    expect(codeReferences(text, jsx)).toBe('unread');
  });

  it.each([
    ['a label', `let s = "", t\nouter:\n${LINE}`],
    ['a return at the end of its line', `function f() {\n  return\n  ${LINE}}\n`],
  ])('after %s is a regular expression, and the import is read', (_name, text) => {
    expect(specs(text)).toEqual(['../apps/api/src/evil.mjs']);
  });

  it('a division on its own line is refused too; on one line it divides', () => {
    expect(codeReferences('const a = b\n  / 2;\n', false)).toBe('unread');
    expect(specs("const a = b / 2; // import('../gone.ts')\n")).toEqual([]);
  });
});

/** Runs `read` under the locale `LC_ALL` names, then puts the setting back. */
function inLocale<T>(locale: string, read: () => T): T {
  const before = process.env.LC_ALL;
  process.env.LC_ALL = locale;
  try {
    return read();
  } finally {
    if (before === undefined) delete process.env.LC_ALL;
    else process.env.LC_ALL = before;
  }
}

describe('a refusal names each file and why', () => {
  const blocked = [
    { file: 'scripts/seed.mjs', why: 'disk' as const },
    { file: 'apps/app/vite.config.ts', why: 'unread' as const },
    { file: 'prototype/home.tsx', why: 'unread' as const },
  ];

  it('in English and Spanish, by reason, without the reasons no file has', () => {
    const english = inLocale('en_US.UTF-8', () => {
      const values = blockedValues(blocked);
      expect(values).toEqual({
        file: 'scripts/seed.mjs',
        disk: '"scripts/seed.mjs"',
        outside: 'none',
        unread: '"apps/app/vite.config.ts" and "prototype/home.tsx"',
      });
      return t('prototype.inputsResolver', values);
    });
    expect(english).toBe(
      'The approval can\'t follow the prototype\'s source inputs, so they are unavailable. These files read the disk when they run: "scripts/seed.mjs". The scan can\'t read these files or what they name: "apps/app/vite.config.ts" and "prototype/home.tsx".',
    );
    const spanish = inLocale('es_ES.UTF-8', () =>
      t(
        'prototype.inputsResolver',
        blockedValues([
          { file: '../x.ts', why: 'outside' },
          { file: '../y.ts', why: 'outside' },
        ]),
      ),
    );
    expect(spanish).toBe(
      'La aprobación no puede seguir las entradas de origen del prototipo, así que no están disponibles. Estos nombran una ruta fuera del repositorio: "../x.ts" y "../y.ts".',
    );
  });

  it('caps each list at ten names and each name at 120 characters, without control characters', () => {
    const many = Array.from({ length: 12 }, (_, n) => ({
      file: `${n ? '' : 'x'.repeat(200)}f${n}\u202e.ts`,
      why: 'unread' as const,
    }));
    const { file, unread } = inLocale('en_US.UTF-8', () => blockedValues(many));
    expect(unread.match(/"/g)).toHaveLength(20);
    expect(unread.endsWith(', and 2 more')).toBe(true);
    expect(`${file}${unread}`).not.toMatch(/\u202e/);
    expect(file).toHaveLength(120);
    expect(file.endsWith('\u2026')).toBe(true);
  });

  it('with no blocked file, every reason says none', () => {
    expect(blockedValues([])).toEqual({ file: '', disk: 'none', outside: 'none', unread: 'none' });
  });
});

describe('file kinds ignore letter case', () => {
  it.each([
    ['apps/app/Metro.config.cjs', 'blocked'],
    ['VITEST.CONFIG.TS', 'blocked'],
    ['prototype/Home.TSX', 'code'],
    ['Dockerfile', 'leaf'],
    ['PACKAGE.JSON', 'manifest'],
    ['.codex/rules/ape.rules', 'leaf'],
    ['.CODEX/Rules/Other.rules', 'leaf'],
    ['rules/ape.rules', 'blocked'],
  ])('%s is %s', (path, kind) => expect(fileKind(path)).toBe(kind));
});
