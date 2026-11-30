// Keep one renderer for the Chromium font sweep. Each route change remounts the real scene.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import product from '../../../buffcore.config.ts';
import { theme } from '../../../design/theme.ts';
import { extensions } from '../extensions.gen.ts';
import '../fonts.ts';
import en from '../i18n/en.ts';
import es from '../i18n/es.json' with { type: 'json' };
import { prototype } from '../prototype/index.tsx';

const Prototype = prototype({
  product,
  theme,
  apiUrl: window.location.origin,
  appUrl: import.meta.env.VITE_APP_URL,
  catalogs: [{ en, es }],
  extensions,
});
const container = document.getElementById('root');
if (!container) throw new Error('Expected a scene root');
const root = createRoot(container);
const draw = () => {
  flushSync(() => root.render(<Prototype />));
  container.dataset.scene = new URLSearchParams(location.search).get('key') ?? '';
};
window.addEventListener('popstate', draw);
draw();
