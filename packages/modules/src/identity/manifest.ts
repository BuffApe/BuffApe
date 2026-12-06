import { emailsCatalog } from '@buffcore/emails';
import { type Catalog, mergeCatalogs } from '@buffcore/i18n';
import { defineModule, type ModuleManifest } from '@buffcore/server';
import { identityEntities } from './entities.ts';
import { liveFlowMember } from './flow-member.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { memberRoutes } from './member-routes.ts';
import migrations from './migrations/index.ts';
import { type IdentityOptions, setIdentityOptions } from './options.ts';
import { github } from './outside/github.ts';
import { outsideProviders } from './outside/provider.ts';
import { outsideRoutes } from './outside/routes.ts';
import { partRoutes } from './part-routes.ts';
import { authRoutes } from './plugin.ts';
import { identityPrivacy } from './privacy.ts';
import { appleService, googleService } from './providers.ts';
import { holdsRight, rightsStep } from './rights.ts';
import { rightsRoutes } from './rights-routes.ts';
import { routes } from './routes.ts';
import { minimal } from './seeds.ts';
import { authenticate } from './service.ts';
import { CODE_SIGN_UP_JOB, runCodeSignUp } from './sign-up-code.ts';

/** The identity module, configured by the product. */
export function identityModule(options: IdentityOptions = {}): ModuleManifest {
  const manifest = defineModule({
    key: 'identity',
    description:
      'Adults who sign in (members and operators), accounts and their members, roles, rights in an account (a role is a set of action keys; a person holds a role and single rights, on the account or one part of it), two-step sign-in for operators and their passkeys (beside the password, or required), sign-up with email, Apple, Google or GitHub (an outside identity linked to one person, its token sealed and only for server code; with a bot check, leaked passwords refused or told as the product sets, and wrong passwords pausing password sign-in), invite codes, and each person’s language.',
    entities: identityEntities,
    migrations,
    routes: [...routes, ...rightsRoutes, ...memberRoutes, ...partRoutes, ...outsideRoutes],
    seeds: { minimal },
    jobs: [{ name: CODE_SIGN_UP_JOB, run: runCodeSignUp }],
    events: { member_signed_up: {}, member_signed_in: {} },
    hooks: { 'server.authenticate': authenticate },
    contributes: [
      ...identityPrivacy,
      rightsStep.add(holdsRight),
      liveFlowMember,
      // Outside sign-in providers (`outside/`): GitHub first; extensions add their own.
      outsideProviders.add({ github }),
    ],
    plugin: authRoutes,
    // Sign in with Apple, Google and GitHub, set up and turned on in Admin › Services.
    services: { apple: appleService, google: googleService, github: github.service },
    catalog: mergeCatalogs([{ en, es }, emailsCatalog]) as Catalog,
  });
  setIdentityOptions(manifest, options);
  return manifest;
}

export default identityModule();
