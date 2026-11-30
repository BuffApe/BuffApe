import { productionSetup } from '@buffcore/config';
import swagger from '@fastify/swagger';
import type { FastifyInstance } from 'fastify';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';
import type { App } from './app.ts';
import { AppError } from './errors.ts';

/** The OpenAPI document of every route, from their schemas: register it before the routes. */
export async function openApi(fastify: FastifyInstance, app: App): Promise<void> {
  const { env, product } = app;
  await fastify.register(swagger, {
    openapi: { openapi: '3.1.0', info: { title: product.name, version: env.APE_RELEASE } },
    transform: jsonSchemaTransform,
  });
}

/**
 * `/v1/openapi.json`: open in development, for a signed-in caller where production's setup runs
 * (staging and production).
 */
export function openApiRoute(fastify: FastifyInstance, app: App): void {
  fastify.get('/v1/openapi.json', { config: { rateLimit: false } }, async (request) => {
    if (productionSetup(app.env.APE_ENV) && !request.ctx.actor)
      throw new AppError('unauthenticated');
    return fastify.swagger();
  });
}
