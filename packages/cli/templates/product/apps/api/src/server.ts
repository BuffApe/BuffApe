import { coreEnvSchema, defineEnv } from '@buffcore/config';
import { startApi } from '@buffcore/server';
import composition from './app.ts';

const env = defineEnv(coreEnvSchema);
const { app } = await startApi(composition, env);
app.log.info(`${app.name} API on ${env.APE_API_URL}`);
