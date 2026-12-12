// A block or a template drawn by its piece's real renderer, as a public page shows it. The markup is
// the renderer's own (text escaped, no script), set in a shadow root with the renderers' styles,
// so neither the page's styles nor the studio's leak into each other; the theme's tokens are CSS
// variables, which reach inside, so light, dark and right to left follow the studio.
import { useLayoutEffect, useRef } from 'react';

export function BlockScene({ html, css, label }: { html: string; css: string; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `:host{display:block;color:var(--text-body);font-family:var(--font-body);font-size:var(--font-size-body-sm);line-height:1.45}${css}`;
    const body = document.createElement('div');
    body.setAttribute('translate', 'no');
    body.setAttribute('dir', 'auto');
    body.innerHTML = html;
    root.replaceChildren(style, body);
  }, [html, css]);
  return <div ref={host} role="img" aria-label={label} />;
}
