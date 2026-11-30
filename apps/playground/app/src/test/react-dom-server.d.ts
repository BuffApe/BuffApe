// The app has no @types/react-dom: what the view tests use of react-dom/server.
declare module 'react-dom/server' {
  export function renderToStaticMarkup(node: import('react').ReactNode): string;
}
