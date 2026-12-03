// The studio's scroll bars: thin, in the theme's colors, light and dark, in every panel that
// scrolls inside the frame. Tokens only, so a host's theme colors them too. The thumb is the strong
// border taken a third of the way toward the subtle text: easy to find, still quiet.
const THUMB = 'color-mix(in srgb, var(--border-strong) 65%, var(--text-subtle))';
export const STUDIO_SCROLLBARS = `
[data-studio-frame],[data-studio-frame] *{scrollbar-width:thin;scrollbar-color:${THUMB} transparent}
[data-studio-frame] ::-webkit-scrollbar,[data-studio-frame]::-webkit-scrollbar{width:var(--space-2);height:var(--space-2)}
[data-studio-frame] ::-webkit-scrollbar-track,[data-studio-frame]::-webkit-scrollbar-track{background:transparent}
[data-studio-frame] ::-webkit-scrollbar-thumb,[data-studio-frame]::-webkit-scrollbar-thumb{background:${THUMB};border-radius:var(--radius-chip)}
[data-studio-frame] ::-webkit-scrollbar-thumb:hover{background:var(--text-subtle)}
[data-studio-frame] ::-webkit-scrollbar-corner{background:transparent}
`;
