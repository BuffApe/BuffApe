export const resolvedPaths = [
  'src/abc/./defghi.tsx',
  'src/abc/unused/../defghi.tsx',
  'src/abc//defghi.tsx',
  'src\\abc\\.\\defghi.tsx',
  'src\\abc\\unused\\..\\defghi.tsx',
  'src\\abc\\\\defghi.tsx',
];
export const resolvedFindings = resolvedPaths.map(() => ({
  path: 'src/[redacted].tsx',
  line: 12,
  message: 'Fix label',
}));
