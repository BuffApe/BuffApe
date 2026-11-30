import type { T } from '@buffcore/i18n';
import type { State } from './seeds.ts';

/** Structural markers and untrusted sample data stay literal; prose goes through t(). */
export function replyText(state: State, t: T): string {
  const replies = {
    headings: `# ${t('fu33.copy.0')}
${t('fu33.copy.1')}

## ${t('fu33.copy.2')}
${t('fu33.copy.3')}**${t('fu33.copy.4')}**${t('fu33.copy.5')}

### ${t('fu33.copy.6')}
- ${t('fu33.copy.7')}[${label(t, 'fu33.copy.8')}](/plan/brief)${t('fu33.copy.9')}
- ${t('fu33.copy.10')}*${t('fu33.copy.11')}*${t('fu33.copy.12')}

#### ${t('fu33.copy.13')}
${t('fu33.copy.14')}
##### ${t('fu33.copy.15')}
${t('fu33.copy.16')}
###### ${t('fu33.copy.17')}
${t('fu33.copy.18')}`,
    table: `## ${t('fu33.copy.19')}
| ${t('fu33.copy.20')} | ${t('fu33.copy.21')} |
| --- | --- |
| ${t('fu33.copy.22')} | ${t('fu33.copy.23')} |
| ${t('fu33.copy.24')} | ${t('fu33.copy.25')} |`,
    long: `## ${t('fu33.copy.26')}
${t('fu33.copy.27')}

| ${t('fu33.copy.28')} | ${t('fu33.copy.29')} | ${t('fu33.copy.30')} | ${t('fu33.copy.31')} | ${t('fu33.copy.32')} |
| --- | --- | --- | --- | --- |
| ${t('fu33.copy.33')} | ${t('fu33.copy.34')} | ${t('fu33.copy.35')} | ${t('fu33.copy.36')} | ${t('fu33.copy.37')} |
| ${t('fu33.copy.38')} | ${t('fu33.copy.39')} | ${t('fu33.copy.40')} | ${t('fu33.copy.41')} | ${t('fu33.copy.42')} |

### ${t('fu33.copy.43')}
${t('fu33.copy.44')}

\`\`\`text
# not a heading
| code | stays code |
| --- | --- |
\`\`\``,
    malicious: `## ${t('fu33.copy.45')}
<img src=x onerror="alert(1)">
<script>alert(1)</script>

[${label(t, 'fu33.copy.46')}](javascript:alert(1)${t('fu33.copy.47')}[${label(t, 'fu33.copy.48')}](data:text/html,bad)${t('fu33.copy.49')}[${label(t, 'fu33.copy.50')}](//example.test)

[${label(t, 'fu33.copy.51')}](https://example.test/guide)${t('fu33.copy.52')}[${label(t, 'fu33.copy.53')}](mailto:hello@example.test)${t('fu33.copy.54')}[${label(t, 'fu33.copy.55')}](#sample-reply)

| ${t('fu33.copy.56')} | ${t('fu33.copy.57')} |
| --- | --- |
| <svg onload=alert(1)> | ${t('fu33.copy.58')} |
| [${label(t, 'fu33.copy.59')}](javascript:bad) | ${t('fu33.copy.60')} |`,
  };
  return replies[state];
}

// Pseudo-locales add decorative brackets; this subset uses plain text link labels.
// Keep the expanded/accented label but preserve the literal Markdown brackets.
function label(t: T, key: string): string {
  return t(key).replaceAll('[', '').replaceAll(']', '');
}
