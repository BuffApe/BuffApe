import type { IncomingMessage } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { saveRoute } from './commands/ui/save-route.ts';

afterEach(() => vi.unstubAllEnvs());

it.each([
  ['en', 'Choose Brief, Plan, Brand, Journeys, Structure, Prototype, Build or Release to save.'],
  [
    'es',
    'Elige Idea, Plan, Marca, Recorridos, Estructura, Prototipo, Construir o Publicar para guardar.',
  ],
])(
  'names Structure among the steps when a save step is unknown or absent (%s)',
  async (locale, detail) => {
    vi.stubEnv('LC_ALL', locale);
    for (const body of [{ step: 'unknown' }, {}]) {
      const reply = await saveRoute(import.meta.dirname).handle({
        body: async () => body,
        req: { headers: {} } as IncomingMessage,
        params: {},
      });
      expect(reply).toEqual({ status: 400, body: { ok: false, detail } });
    }
  },
);
