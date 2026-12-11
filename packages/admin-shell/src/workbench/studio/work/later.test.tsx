// The studio's later pages (building, running, extensions): each moment draws its sample in English
// and Spanish with every string through the catalog (no plain English left under en-XA), and the
// pages say what the moment is about. The sample is the playground's own (Notes), as the scenes use it.
import { AGENT_TABLE } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
// The playground's sample for the scenes; only values are read from it.
import { studioLater } from '../../../../../../apps/playground/prototype/studio-later-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { plainEnglish } from '../../../test/helpers.tsx';
import { studioCatalog } from '../i18n/index.ts';
import type { LaterMoment } from './later.ts';
import { StudioLater } from './StudioLater.tsx';

const MOMENTS = Object.keys(studioLater.talk) as LaterMoment[];

function draw(moment: LaterMoment, locale: string) {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], pseudo: true, locale });
  return render(
    <I18nProvider translator={translator}>
      <StudioLater
        moment={moment}
        sample={studioLater}
        layout="wide"
        appUrl="http://localhost:4302"
      />
    </I18nProvider>,
  );
}

/** Every string the sample holds, and what Intl writes for its dates: not hard-coded copy. */
function words(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    out.add(value);
  } else if (Array.isArray(value)) for (const v of value) words(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) words(v, out);
  return out;
}
const intl = 'Jan Feb Mar Apr May Jun Jul Aug Sep Sept Oct Nov Dec AM PM UTC'.split(' ');
// The agent table's names and makers are data too: "Add an agent" lists them, never translated.
const agents = AGENT_TABLE.flatMap((row) => [row.name, row.by]);
const data = [...words(studioLater), ...intl, ...agents].sort((a, b) => b.length - a.length);

describe('the studio’s later moments', () => {
  it('lists twenty-five moments', () => {
    expect(MOMENTS).toHaveLength(25);
  });

  for (const moment of MOMENTS) {
    it(`${moment}: draws in English and Spanish, with no plain English under en-XA`, () => {
      const en = draw(moment, 'en');
      const html = en.container.innerHTML;
      expect(html.length).toBeGreaterThan(500);
      en.unmount();
      const es = draw(moment, 'es');
      expect(es.container.innerHTML).not.toBe(html);
      expect(`${html}${es.container.innerHTML}`).not.toMatch(/studio\.(later|frame)\./);
      es.unmount();
      const xa = draw(moment, 'en-XA');
      expect(plainEnglish(xa.container, data)).toEqual([]);
      xa.unmount();
    });
  }

  it('asks the person to pass each customer’s words on, one at a time', () => {
    const { container } = draw('issues', 'en');
    const text = container.textContent ?? '';
    expect(text).toContain('Pass to the agent');
    expect(text).toContain('Passed to the agent');
    expect(text).toContain('2 of 4 passed to the agent');
  });

  it('names what only the person approves', () => {
    expect(draw('release', 'en').container.textContent).toContain(
      'A release always waits for you.',
    );
    expect(draw('extadd', 'en').baseElement.textContent).toContain('Only you approve these');
    expect(draw('revision', 'en').container.textContent).toContain('always waits for you');
  });

  it('draws the host as the person’s own server with one card for a host', () => {
    const text = draw('host', 'en').baseElement.textContent ?? '';
    expect(text).toContain('Your own server');
    expect(text).toContain('Run by a host');
    expect(text).toContain('every place is empty');
  });

  it('puts the extension’s real app screen before the rest of its page', () => {
    const html = draw('extpage', 'en').container.innerHTML;
    expect(html.indexOf('/_scene')).toBeGreaterThan(-1);
    expect(html.indexOf('/_scene')).toBeLessThan(html.indexOf('What it adds'));
  });
});
