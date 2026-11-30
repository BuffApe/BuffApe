import { createRoot } from 'react-dom/client';
import { createPrototype } from '../../../prototype/create.tsx';

const Prototype = createPrototype({
  product: { name: 'Legacy console', locales: ['en'] },
  appUrl: new URLSearchParams(location.search).get('app') ?? '',
  home: true,
  scenes: { scenes: [], flows: [] },
  views: {},
});
const root = document.getElementById('root');
if (!root) throw new Error('Missing console root');
createRoot(root).render(<Prototype />);
