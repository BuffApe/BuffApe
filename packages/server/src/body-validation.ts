import type { FastifyRequest } from 'fastify';
import { validatorCompiler } from 'fastify-type-provider-zod';

const missingBody = Symbol('missing body');

/** Fastify turns undefined into null before validation; keep missing bodies distinct from JSON null. */
export async function preserveMissingBody(request: FastifyRequest): Promise<void> {
  if (request.body === undefined) request.body = missingBody;
}

export const routeValidatorCompiler: typeof validatorCompiler = (definition) => {
  const validate = validatorCompiler(definition);
  if (definition.httpPart !== 'body') return validate;
  return (value: unknown) => validate(value === missingBody ? undefined : value);
};
