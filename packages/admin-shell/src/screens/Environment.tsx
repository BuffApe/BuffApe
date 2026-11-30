// Admin › Environment: which environment this is, and its configuration (no secrets).
// The console shows what it was built with and what the API's health check says.
import {
  getEnvironment,
  type Environment as ServerEnvironment,
} from '@buffcore/contracts/environment';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useQuery } from '@tanstack/react-query';
import { type ProductInfo, useAdmin } from '../admin-context.ts';
import { Badge, type ServiceStatus } from '../components/Badge.tsx';
import { EnvBadge, type Environment } from '../components/EnvBadge.tsx';
import { KV } from '../components/KV.tsx';
import { Page } from '../components/Page.tsx';
import { Panel } from '../components/Panel.tsx';
import { captionText, monoText } from '../components/styles.ts';
import { useFormat } from '../hooks.ts';

/** `GET /health`: `ok` or `down` per dependency, and the API's release. */
export interface Health {
  status: 'ok' | 'down';
  checks: Record<string, 'ok' | 'down'>;
  release: string;
}

export interface EnvironmentViewProps {
  environment: Environment;
  product: ProductInfo;
  /** The console's own release, when the build says. */
  release?: string | undefined;
  /** Undefined while checking; null when the API didn't answer (unknown, never healthy). */
  health: Health | null | undefined;
  /** The API answered that it is down. */
  apiDown?: boolean;
  /** What the API says about itself (`GET /v1/admin/environment`); undefined while loading. */
  server?: ServerEnvironment | undefined;
}

const asStatus = (check: 'ok' | 'down' | undefined): ServiceStatus =>
  check === 'ok' ? 'healthy' : check === 'down' ? 'down' : 'unknown';

export function EnvironmentView({
  environment,
  product,
  release,
  health,
  apiDown = false,
  server,
}: EnvironmentViewProps) {
  const t = useT();
  const f = useFormat();
  const none = <span style={captionText}>{t('admin.common.none')}</span>;
  const apiStatus: ServiceStatus = apiDown ? 'down' : health ? asStatus(health.status) : 'unknown';
  return (
    <>
      <Panel title={t('admin.environment.console')}>
        <KV
          items={[
            [t('admin.environment.environment'), <EnvBadge key="env" env={environment} />],
            [t('admin.environment.product'), product.name],
            [
              t('admin.environment.buffcore'),
              <span key="v" style={monoText}>
                {product.buffcore}
              </span>,
            ],
            [
              t('admin.environment.platforms'),
              f.list(product.platforms.map((p) => t(`admin.platforms.${p}`))),
            ],
            [t('admin.environment.languages'), f.list(product.locales.map((l) => f.language(l)))],
            [
              t('admin.environment.features'),
              product.features.length ? (
                <span key="f" style={monoText}>
                  {product.features.join(' · ')}
                </span>
              ) : (
                none
              ),
            ],
            [
              t('admin.environment.consoleRelease'),
              release ? (
                <span key="r" style={monoText}>
                  {release}
                </span>
              ) : (
                none
              ),
            ],
          ]}
        />
      </Panel>
      <Panel title={t('admin.environment.api')}>
        <KV
          items={[
            [
              t('admin.environment.apiStatus'),
              <Badge key="s" status={health === undefined && !apiDown ? 'unknown' : apiStatus} />,
            ],
            [
              t('admin.environment.apiRelease'),
              health ? (
                <span key="r" style={monoText}>
                  {health.release}
                </span>
              ) : (
                none
              ),
            ],
            ...(server
              ? ([
                  [
                    t('admin.environment.serverEnvironment'),
                    // A test server has no name of its own on the badge: it reads as development.
                    <EnvBadge
                      key="se"
                      env={server.environment === 'test' ? 'development' : server.environment}
                    />,
                  ],
                  [
                    t('admin.environment.modules'),
                    <span key="m" style={monoText}>
                      {server.modules.map((m) => m.key).join(' · ')}
                    </span>,
                  ],
                  [t('admin.environment.aiMode'), t(`admin.environment.aiModes.${server.aiMode}`)],
                  [t('admin.environment.email'), t(`admin.environment.emailModes.${server.email}`)],
                ] as const)
              : []),
            ...Object.keys(health?.checks ?? { database: undefined, redis: undefined }).map(
              (name) =>
                [
                  t(`admin.environment.checks.${name}`),
                  <Badge key={name} status={asStatus(health?.checks[name])} />,
                ] as const,
            ),
          ]}
        />
        {health === undefined && !apiDown && (
          <span style={captionText}>{t('admin.environment.checking')}</span>
        )}
        {health === null && !apiDown && (
          <span style={captionText}>{t('admin.environment.noAnswer')}</span>
        )}
      </Panel>
    </>
  );
}

export function EnvironmentScreen() {
  const { api, product, environment, release } = useAdmin();
  const health = useQuery({
    queryKey: ['GET', '/health'],
    queryFn: () => api.request<Health>('GET', '/health'),
    retry: false,
  });
  const apiDown = health.error ? (health.error as { status?: number }).status === 503 : false;
  const server = useRoute(api, getEnvironment, {}, { retry: false });
  return (
    <Page>
      <EnvironmentView
        environment={environment}
        product={product}
        release={release}
        health={health.isPending ? undefined : (health.data ?? null)}
        apiDown={apiDown}
        server={server.data}
      />
    </Page>
  );
}
