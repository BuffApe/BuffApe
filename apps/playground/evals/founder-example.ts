import { drainJobs } from '@buffcore/server/testing';
import {
  askFounder,
  closeFounder,
  founderApp,
  planAction,
  readAsk,
} from '../src/evals/founder-app.ts';
import { campaignMail, founderOutcome } from '../src/evals/founder-outcome.ts';
import { exampleI18n } from '../src/modules/intake/example.ts';

// Never imported by pnpm test. This uses a disposable synthetic app and its test email outbox,
// even with a live model: a person opts into AI costs, never emails real members from this script.
const t = exampleI18n.forLocale(process.env.APE_LOCALE ?? 'en');
const mode = process.env.APE_AI_MODE ?? 'fixture';
if (mode !== 'fixture' && (mode !== 'live' || process.env.APE_ALLOW_LIVE_AI !== '1')) {
  throw new Error(t('intake.eval.liveRequired'));
}
const app = await founderApp(mode);
try {
  const ask = await askFounder(app);
  console.log(t('intake.eval.answer'), ask.answer?.text ?? ask.failure);
  const planned = await planAction(app, ask.id, 'plan');
  console.log(t('intake.eval.plan'), JSON.stringify(planned.json().plan, null, 2));
  const before = campaignMail(app).length;
  const approved = await planAction(app, ask.id, 'approve');
  if (planned.statusCode !== 200 || approved.statusCode !== 200)
    throw new Error(t('intake.eval.fail'));
  await drainJobs(app.app, { timeoutMs: 180_000 });
  const outcome = await founderOutcome(app, await readAsk(app, ask.id), before);
  console.log(t('intake.eval.reached'), outcome.reached);
  console.log(t(outcome.passed ? 'intake.eval.pass' : 'intake.eval.fail'));
  if (!outcome.passed) {
    console.log(outcome.checks);
    process.exitCode = 1;
  }
} finally {
  await closeFounder(app);
}
