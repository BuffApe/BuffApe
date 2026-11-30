import { createI18n } from '@buffcore/i18n';
import { en } from './intake.en.ts';
import { es } from './intake.es.ts';
import type { DeployWarning } from './server/deploy-warnings.ts';

const translator = createI18n({ catalogs: [{ en, es }] });
const locale = () => new Intl.NumberFormat().resolvedOptions().locale;
export const t = (key: string, values?: Record<string, unknown>) =>
  translator.t(locale(), key, values);

export const intakeWarningText = (warning: DeployWarning): string =>
  'kind' in warning
    ? t('intake.unavailable')
    : t('intake.orphan', {
        ...warning,
        count: new Intl.NumberFormat(locale()).format(warning.count),
      });

export function printIntakeWarnings(warnings: DeployWarning[], log: (line: string) => void): void {
  for (const warning of warnings) log(intakeWarningText(warning));
}
