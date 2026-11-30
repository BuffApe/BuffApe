import type { RouteDef, RouteRequest } from '@buffcore/contracts';
import { validationErrors } from '@buffcore/i18n';
import { AppError } from './errors.ts';

/** What a caller sends to `runAction`: the route's parts, checked against its schemas. */
export interface ActionInput {
  params?: unknown;
  query?: unknown;
  body?: unknown;
}

/** The input as the route's schemas read it, or `validation_failed` naming each problem. */
export function parseInput(
  route: RouteDef,
  input: ActionInput,
  locale: string,
): RouteRequest<RouteDef> {
  const issues: { path: string; message: string }[] = [];
  const error = validationErrors(locale);
  const read = (part: 'params' | 'query' | 'body', fallback: unknown) => {
    const schema = route[part];
    if (!schema) return fallback;
    const parsed = schema.safeParse(input[part] ?? fallback, { error });
    if (parsed.success) return parsed.data;
    for (const issue of parsed.error.issues) {
      issues.push({ path: [part, ...issue.path].join('/'), message: issue.message });
    }
    return undefined;
  };
  const request = {
    params: read('params', {}),
    query: read('query', {}),
    body: read('body', undefined),
  };
  if (issues.length > 0) throw new AppError('validation_failed', { issues });
  return request as RouteRequest<RouteDef>;
}
