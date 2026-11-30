import { z } from 'zod';
import { route } from '../route.ts';

/** Admin › Environment: which environment this is and how it's composed. Never secrets. */
export const Environment = z.object({
  environment: z.enum(['development', 'test', 'staging', 'production']),
  release: z.string(),
  buffcore: z.string(),
  product: z.object({
    name: z.string(),
    platforms: z.array(z.string()),
    locales: z.array(z.string()),
    features: z.array(z.string()),
  }),
  modules: z.array(z.object({ key: z.string(), owner: z.enum(['buffcore', 'product']) })),
  aiMode: z.enum(['fixture', 'record', 'live']),
  /** Where email goes: the test outbox, files, the email service that's on, or nowhere. */
  email: z.enum(['outbox', 'files', 'resend', 'ses', 'smtp', 'none']),
});
export type Environment = z.infer<typeof Environment>;

export const getEnvironment = route({
  method: 'GET',
  path: '/v1/admin/environment',
  response: Environment,
  roles: ['owner'],
  name: 'get_environment',
  description:
    'Which environment and release this is, the product configuration and the modules that are on. No secrets.',
  closedBecause: "An operator's console action",
});
