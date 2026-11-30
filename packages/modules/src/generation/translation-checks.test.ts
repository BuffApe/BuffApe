import { describe, expect, it } from 'vitest';
import { termsUsed, translationChecks } from './translation-checks.ts';

/** `t` that shows the key and its values, so each reason's parts can be read. */
const t = (key: string, values?: Record<string, unknown>) => `${key} ${JSON.stringify(values)}`;
const check = (source: unknown, translated: unknown, glossary: Record<string, string> = {}) =>
  translationChecks(t, 'en', { source, translated, to: 'es', glossary });
const passes = { shape: null, placeholders: null, glossary: null };

describe('translation checks', () => {
  it('pass a translation with the same shape, numbers and placeholders', () => {
    const source = {
      title: 'You have {count, plural, one {# note} other {# notes}}',
      steps: ['Open {app}', 'Tap <b>Pin</b>'],
      order: 3,
      pinned: true,
    };
    const translated = {
      title: 'Tienes {count, plural, one {# nota} other {# notas}}',
      steps: ['Abre {app}', 'Toca <b>Fijar</b>'],
      order: 3,
      pinned: true,
    };
    expect(check(source, translated)).toEqual(passes);
  });

  it('fail a changed shape: a field, a list or a number', () => {
    expect(check({ a: 'x', b: 'y' }, { a: 'x' }).shape).toContain('"path":"content"');
    expect(check({ a: ['x', 'y'] }, { a: ['x'] }).shape).toContain('"path":"content/a"');
    expect(check({ a: { n: 3 } }, { a: { n: 4 } }).shape).toContain('"path":"content/a/n"');
    expect(check({ a: 'x' }, { a: 1 }).shape).toContain('"path":"content/a"');
    expect(check({ a: { b: 'x' } }, { a: ['x'] }).shape).toContain('"path":"content/a"');
    expect(check('x', null).shape).toContain('"path":"content"');
  });

  it("fail a lost, renamed or broken placeholder, and skip a source that isn't a message", () => {
    const lost = check({ text: 'Hi {name}' }, { text: 'Hola' }).placeholders;
    expect(lost).toContain('"path":"content/text"');
    expect(lost).toContain('{name}');
    expect(check({ text: 'Hi {name}' }, { text: 'Hola {nombre}' }).placeholders).not.toBeNull();
    expect(check({ text: 'Hi {name}' }, { text: 'Hola {name' }).placeholders).not.toBeNull();
    expect(
      check({ text: '{n, plural, one {a} other {b}}' }, { text: '{n, select, x {a} other {b}}' })
        .placeholders,
    ).toBeNull(); // the same argument: ICU types are the translator's
    expect(check({ text: 'Odd { brace' }, { text: 'Llave { rara' })).toEqual(passes);
  });

  it("fail a glossary term the source uses whose approved translation isn't there", () => {
    const glossary = { 'Times table': 'tabla de multiplicar', notes: 'notas' };
    const missing = check(
      { text: 'Practise the times table' },
      { text: 'Practica la tabla' },
      glossary,
    );
    expect(missing.glossary).toContain('generation.checks.glossaryTerm');
    expect(missing.glossary).toContain('Times table');
    expect(
      check({ text: 'The times table' }, { text: 'La Tabla de multiplicar' }, glossary).glossary,
    ).toBeNull();
  });

  it('send the purpose only the terms the items use', () => {
    const items = [{ content: { text: 'Pin your Notes' } }, { content: { list: ['a'] } }];
    expect(termsUsed(items, { notes: 'notas', 'times table': 'tabla' })).toEqual({
      notes: 'notas',
    });
  });
});
