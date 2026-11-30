/** Split shell lists without interpreting quoted arguments or changing any command's text. */
function commands(text: string): { start: number; end: number; operator: string }[] {
  const parts: { start: number; end: number; operator: string }[] = [];
  let quote = '';
  let start = 0;
  let operator = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '^' || (char === '\\' && process.platform !== 'win32' && quote !== "'")) {
      i++;
      continue;
    }
    if (quote) {
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    const op = text.slice(i, i + 2);
    if (op === '&&' || op === '||' || char === ';') {
      parts.push({ start, end: i, operator });
      operator = char === ';' ? ';' : op;
      i += operator.length - 1;
      start = i + 1;
    }
  }
  parts.push({ start, end: text.length, operator });
  return parts;
}

/** Once a snapshot is reached, preserve its arguments and the dependent suffix on main. */
export function deferredCheck(text: string): { before?: string; after?: string } {
  const parts = commands(text);
  const index = parts.findIndex(({ start, end }) =>
    /^(?:(?:pnpm|npx)\s+(?:(?:exec|run)\s+)?)?ape\s+prototype\s+snapshot(?:\s|$)/.test(
      text.slice(start, end).trim(),
    ),
  );
  if (index < 0)
    return /\bape\s+prototype\s+snapshot\b/.test(text) ? { after: text } : { before: text };
  // A later fallback can change an earlier failure into success; let the shell decide it all.
  if (parts.some((part) => part.operator === '||')) return { after: text };
  if (parts.slice(1, index + 1).some((part) => part.operator !== '&&')) return { after: text };
  const part = parts[index];
  if (!part) return { before: text };
  return {
    ...(index > 0 ? { before: text.slice(0, parts[index - 1]?.end).trim() } : {}),
    after: text.slice(part.start).trim(),
  };
}

export function deferredSnapshots(commands: readonly string[]): string[] {
  return commands.flatMap((command) => {
    const after = deferredCheck(command).after;
    return after ? [after] : [];
  });
}
