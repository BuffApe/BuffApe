// Admin › Environment names the API's environment as it is: staging reads "Staging" (and
// "Preproducción" in Spanish), never "Development".
import type { Environment } from '@buffcore/contracts/environment';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { product, renderIn } from '../test/helpers.tsx';
import { EnvironmentView } from './Environment.tsx';

const server = (environment: Environment['environment']): Environment => ({
  environment,
  release: 'r1',
  buffcore: '0.6.0',
  product: { name: 'playground', platforms: ['web'], locales: ['en'], features: [] },
  modules: [{ key: 'identity', owner: 'buffcore' }],
  aiMode: 'fixture',
  email: 'none',
});

/** What the "API environment" row shows, with the console itself set to Preview. */
function apiEnvironment(environment: Environment['environment'], locale = 'en') {
  renderIn(
    <EnvironmentView
      environment="preview"
      product={product}
      health={null}
      server={server(environment)}
    />,
    locale,
  );
  const label = locale === 'es' ? 'Entorno de la API' : 'API environment';
  return screen.getByText(label).nextElementSibling?.textContent;
}

describe('the API environment', () => {
  it.each([
    ['development', 'Development'],
    ['test', 'Development'],
    ['staging', 'Staging'],
    ['production', 'Production'],
  ] as const)('shows %s as %s', (environment, name) => {
    expect(apiEnvironment(environment)).toBe(name);
  });

  it('names staging in Spanish too', () => {
    expect(apiEnvironment('staging', 'es')).toBe('Preproducción');
  });
});
