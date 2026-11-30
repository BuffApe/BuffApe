/** Exact empty-state prose is not a question. Other saved words are kept verbatim. */
export const questionKey = (question: string, number: number) => `${number}:${question}`;

export function questionLines(text: string): { question: string }[] {
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim())
    .filter((line) => {
      const prose = line.replace(/[.!]+$/, '').toLocaleLowerCase('en');
      return (
        prose &&
        ![
          'none',
          'none at the moment',
          'no open questions',
          'ninguna',
          'ninguna por el momento',
          'no hay preguntas abiertas',
        ].includes(prose)
      );
    })
    .map((question) => ({ question }));
}

/** English and Spanish prompts for a choice or approach; descriptive what/qué prompts stay in chat. */
export function isChoiceQuestion(question: string): boolean {
  return (
    /^(?:which|how|should|choose)\b/i.test(question.trim()) ||
    /^¿?\s*(?:cu[aá]l(?:es)?|con qu[eé]|c[oó]mo|deber[ií]amos|elige)\s/i.test(question.trim()) ||
    /\s(?:or|o)\s.+\?\s*$/i.test(question)
  );
}
