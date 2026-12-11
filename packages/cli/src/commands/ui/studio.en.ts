export const en = {
  'ui.title': '{name} studio',
  'ui.theme.refused': 'The studio cannot start with this theme ({count} problems):',
  'ui.theme.shape':
    "theme: not a theme like studioTheme; make one with extendStudioTheme('{ key, label, color, … }')",
  'ui.theme.mode': "{mode}: not one of the studio's modes (light, dark, contrast)",
  'ui.theme.name': '{where}: {name} is not a token name (lowercase letters, digits and dashes)',
  'ui.theme.color': '{where}: {name} must be a #rrggbb, rgb() or rgba() color',
  'ui.theme.shadow':
    '{where}: {name} must be none, or shadows made of lengths, #colors, rgb() or rgba(), and inset',
  'ui.theme.tokens': '{where}: {name} must be a #rrggbb color, a length, a number or a shadow',
  'ui.theme.number': '{where}: {name} must be a number',
  'ui.theme.easing': 'easing: {name} must be four numbers',
  'ui.theme.font':
    'font: {name} must list family names of letters, digits, spaces, dashes and underscores',
  'ui.theme.key': 'key: must be 1 to 64 letters, digits, dashes or underscores',
  'ui.theme.label': 'label: must be one line of text',
  'ui.theme.allow':
    "allow: a host's theme may set aside only the studio's own checks (control-edges, status-words)",
  'ui.gitBusy':
    'Git is busy: an agent’s turn changed git’s settings, and the check after it will restore them. Try again when the turn ends.',
  'ui.request.invalid': 'Not a request the studio takes.',
  'ui.outside.signIn': 'Outside sources need host sign-in.',
  'ui.outside.timeout':
    'The outside source time limit must be a whole number from 1 to 30,000 milliseconds.',
  'ui.outside.source':
    'An outside source needs a plain-text name of 1 to 40 characters and a read hook.',
  'ui.outside.invalid': 'Name one outside change to merge.',
  'ui.outside.lockReleased':
    'ape studio: the host had not ended its outside merge of {change} {ms} ms after its answer was due; the merge queue is free again.',
  'ui.outside.unavailable': 'No outside sources are available.',
  'ui.address.local': "Only this computer's own address opens the studio.",
  'ui.studio': 'Open the studio on real state (preview)',
};
