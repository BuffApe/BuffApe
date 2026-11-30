import { createRoot } from 'react-dom/client';
import { StudioRoot } from '../mount.tsx';

const element = document.getElementById('root');
if (!element) throw new Error('Missing fixture root');
createRoot(element).render(
  <StudioRoot
    token="test"
    parts={{
      'tabs:brief': [
        {
          id: 'tall',
          label: 'Tall content',
          draw: () => <div style={{ blockSize: 2000 }}>Host content</div>,
        },
      ],
    }}
  />,
);
