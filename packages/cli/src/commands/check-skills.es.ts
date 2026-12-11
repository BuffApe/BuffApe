import type { en } from './check-skills.en.ts';

export const es: Record<keyof typeof en, string> = {
  'skills.command':
    'Falla si una habilidad de BuffCore no tiene la forma debida: la forma de activación y la longitud de su descripción, la marca de inicio por una persona, el tamaño y las referencias de las habilidades largas, las compuertas de ape-diagnose, las preguntas por rondas',
  'skills.form':
    '{skill}: la descripción no tiene forma de activación ("<qué es>. Use when <caso>, <caso>.")',
  'skills.length': '{skill}: la descripción tiene {length} caracteres, más de {limit}',
  'skills.flag':
    '{skill}: la inicia una persona, así que su cabecera necesita disable-model-invocation: true',
  'skills.size':
    '{skill}: SKILL.md tiene {size} bytes, más de {limit}: pasa el detalle de un solo camino a references/',
  'skills.noReferences': '{skill}: una habilidad larga sin ningún enlace a references/',
  'skills.pointer': '{skill}: {file} apunta a {target}, que no existe',
  'skills.orphan': '{skill}: {file} está en references/ pero SKILL.md nunca apunta a él',
  'skills.missing': 'falta {skill}',
  'skills.gate': '{skill}: falta la compuerta "{gate}"',
  'skills.rounds':
    '{skill}: hace que el agente pregunte al dueño, pero nunca dice que pregunte por rondas',
  'skills.roundWording': '{skill}: falta el texto de las preguntas por rondas "{words}"',
  'skills.copyMissing':
    '{skill}: .agents/skills no tiene una copia: copia ahí .claude/skills/{skill}',
  'skills.copyDiffers':
    '{skill}: su copia en .agents/skills es distinta de .claude/skills/{skill}: cópiala de nuevo',
  'skills.copyStray':
    '{skill}: .agents/skills tiene una copia, pero .claude/skills no tiene esa habilidad: borra la copia',
};
