/**
 * The prototype viewer's strings: the English source; Spanish is in `prototype.es.json`. Only the
 * prototype entry (`@buffcore/admin-shell/prototype`, development only) loads them.
 */
export default {
  'admin.prototype.title': 'Prototype',
  'admin.prototype.list': 'Scenes and flows',
  'admin.prototype.appScenes': 'App',
  'admin.prototype.adminScenes': 'Admin console',
  'admin.prototype.flows': 'Flows',
  'admin.prototype.app': 'The app',
  'admin.prototype.appItem': 'Working app',
  'admin.prototype.appOpen': 'Open in a new tab',
  'admin.prototype.appNote':
    'The app keeps the product’s theme. The scenes are still here, in the rail: pick one to see it in its frame.',
  'admin.prototype.mode': 'Mode',
  'admin.prototype.scale': 'Text scale',
  'admin.prototype.scaleOption': 'Text {scale, number, percent}',
  'admin.prototype.frame.phone': 'Phone',
  'admin.prototype.frame.tablet': 'Tablet',
  'admin.prototype.frame.desktop': 'Desktop',
  'admin.prototype.frame.admin': 'Admin console',
  'admin.prototype.open': 'Open alone',
  'admin.prototype.step': 'Step {step} of {count}: {caption}',
  'admin.prototype.back': 'Back',
  'admin.prototype.next': 'Next',
  'admin.prototype.empty': 'No scenes yet',
  'admin.prototype.emptyBody': 'Add scenes to prototype/scenes.ts with defineScenes.',
  'admin.prototype.noApp': 'The app’s scenes need its address: pass appUrl to createPrototype.',
  'admin.prototype.missing': 'There is no admin scene called “{key}”.',
} satisfies Record<string, string>;
