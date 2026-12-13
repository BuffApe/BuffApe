import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkEvent } from './check.ts';
import { EVENTS } from './events.ts';
import { eventsMarkdown } from './markdown.ts';
import { NOT_SENT_YET, unsentEvent, unsentValue } from './not-sent.ts';
import { SAMPLE_EVENTS, sampleEvents, sampleValue } from './sample.ts';

describe('the public list', () => {
  it('names every sent event and every property in its table', () => {
    const text = eventsMarkdown();
    for (const [name, event] of Object.entries(EVENTS)) {
      if (unsentEvent(name)) continue;
      const row = text.split('\n').find((line) => line.startsWith(`| \`${name}\` |`));
      expect(row, name).toBeDefined();
      for (const key of Object.keys(event.props)) expect(row).toContain(`\`${key}\`: `);
    }
    expect(text).toContain('`15-60`');
    expect(text).toContain('a whole number');
    expect(text).toContain('an install ID');
  });

  it('names what is not sent yet after the table, never in it', () => {
    const text = eventsMarkdown();
    const [table, note] = text.split('## Not sent yet');
    expect(note).toContain("the studio's pieces for them are still to come");
    expect(table).not.toContain('| `loop_step_done` |');
    expect(note).toContain('- `loop_step_done`: ');
    for (const name of ['place_opened', 'error_shown', 'update_notice'])
      expect(table).toContain(`| \`${name}\` |`);
    expect(note).toContain('- `check_finished` with `kind` `types`, `lint`, `tests`');
    expect(table).toContain('| `check_finished` |');
  });

  it('notes only declared events, properties and choice values; the check still accepts them', () => {
    for (const entry of NOT_SENT_YET) {
      const event = EVENTS[entry.event];
      expect(event, entry.event).toBeDefined();
      if (!('prop' in entry)) continue;
      const prop = (event.props as Record<string, { kind: string; values?: readonly string[] }>)[
        entry.prop
      ];
      expect(prop?.kind, `${entry.event}.${entry.prop}`).toBe('choice');
      for (const value of entry.values) expect(prop?.values).toContain(value);
    }
    expect(unsentEvent('loop_step_done')).toBe(true);
    expect(unsentEvent('place_opened')).toBe(false);
    expect(unsentEvent('check_finished')).toBe(false);
    expect(unsentValue('check_finished', 'kind', 'tests')).toBe(true);
    expect(unsentValue('check_finished', 'kind', 'sizes')).toBe(false);
    expect(unsentValue('place_opened', 'place', 'brief')).toBe(false);
    const at = '2026-12-12T10:00:00.000Z';
    expect(
      checkEvent({ name: 'place_opened', at, props: { surface: 'studio', place: 'brief' } }),
    ).not.toBeNull();
    expect(
      checkEvent({
        name: 'check_finished',
        at,
        props: { surface: 'agent', kind: 'tests', ok: true },
      }),
    ).not.toBeNull();
  });

  it('is what docs/EVENTS_LIST.md holds (pnpm --filter @buffcore/analytics events-list)', () => {
    const committed = readFileSync(
      join(import.meta.dirname, '../../../docs/EVENTS_LIST.md'),
      'utf8',
    );
    expect(committed.replaceAll('\r\n', '\n')).toBe(eventsMarkdown());
  });
});

describe('the sample', () => {
  it('shows about three events with values from the declarations', () => {
    const at = new Date('2026-12-12T10:00:00.000Z');
    const events = sampleEvents({ version: '0.8.54', at });
    expect(events.map((e) => e.name)).toEqual(SAMPLE_EVENTS);
    expect(events[0]).toEqual({
      name: 'studio_opened',
      at: at.toISOString(),
      props: {
        surface: 'studio',
        version: '0.8.54',
        system: 'windows',
        processor: 'x64',
        node: 24,
        agent: 'claude-code',
        level: 'auto',
      },
    });
    expect(events[1]?.props).toEqual({
      surface: 'studio',
      ok: true,
      seconds: '5-15',
      target: 'web',
    });
    expect(sampleEvents()[0]?.props).toMatchObject({ version: '1.0.0' });
    for (const event of sampleEvents()) {
      expect(unsentEvent(event.name), event.name).toBe(false);
      for (const [key, value] of Object.entries(event.props))
        expect(unsentValue(event.name, key, value), `${event.name}.${key}`).toBe(false);
    }
    expect(
      checkEvent({
        name: 'install_merged',
        at: at.toISOString(),
        props: { surface: 'agent', from: sampleValue({ kind: 'install' }) },
      }),
    ).not.toBeNull();
  });
});
