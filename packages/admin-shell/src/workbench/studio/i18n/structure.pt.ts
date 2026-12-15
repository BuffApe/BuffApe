import type { Messages } from '@buffcore/i18n';

const messages: Messages = {
  'studio.structure.sampleDuplicate':
    'Duas seções se chamam Notas para membros no app. Dê a cada seção um nome próprio e tente de novo.',
  'studio.structure.fix': 'Pedir a {agent} para corrigir',
  'studio.structure.fixAsk':
    'O arquivo de estrutura tem um problema: {problem} Corrija plan/structure.md, e a mudança que lista a mesma tela se ela a nomeia do mesmo jeito, para que a estrutura seja lida sem erros.',
  'studio.structure.invalid':
    'O arquivo de estrutura precisa de uma correção antes que suas linhas possam ser mostradas.',
  'studio.structure.sampleMissing':
    'Arquivo precisa de uma primeira tela. Escolha onde Arquivo abre e tente de novo.',
  'studio.frame.page.structure': 'Estrutura',
  'studio.frame.hint.structure': 'Seções e primeiras telas',
  'studio.structure.title': 'Dê uma forma ao seu app',
  'studio.structure.sub':
    'Depois das jornadas, antes do primeiro protótipo. Comece pelos lugares de que as pessoas precisam.',
  'studio.structure.questions': 'Seu app, em palavras simples',
  'studio.structure.q.sections': 'Quais são as seções do seu app?',
  'studio.structure.q.main': 'Quais devem estar sempre à mão, e qual vem primeiro?',
  'studio.structure.q.people': 'Quem vê cada parte?',
  'studio.structure.q.screens': 'Onde cada seção começa, e o que se abre a partir dela?',
  'studio.structure.askAgain':
    'Revise estas escolhas de novo quando mudarem as seções, os públicos ou a seção dona de cada tela.',
  'studio.structure.fromJourneys': 'Comece pelas suas jornadas',
  'studio.structure.fromHelp':
    'Use esses caminhos para rascunhar seções e primeiras telas, depois corrija o rascunho no chat de planejamento.',
  'studio.structure.noJourneys':
    'Ainda não há jornadas listadas. Descreva no chat de planejamento os lugares de que suas pessoas precisam.',
  'studio.structure.start': 'Rascunhar a estrutura pelas jornadas',
  'studio.structure.correct': 'Corrigir a estrutura no chat',
  'studio.structure.file': 'O arquivo de estrutura',
  'studio.structure.fileHelp':
    'Uma linha por seção, seguida de notas curtas sobre telas aninhadas, destinos de retorno, celular e telas largas.',
  'studio.structure.empty':
    'Ainda não há arquivo de estrutura para revisar. Comece com um rascunho a partir das jornadas antes do próximo protótipo afetado.',
  'studio.structure.boundary':
    'Quem vê o quê é uma escolha de planejamento. As regras de acesso existentes ainda decidem o que uma pessoa pode abrir.',
  'studio.structure.order': 'A ordem do arquivo ordena as seções principais.',
  'studio.structure.column.section': 'Seção',
  'studio.structure.column.screen': 'Primeira tela',
  'studio.structure.column.who': 'Quem',
  'studio.structure.column.place': 'Lugar',
  'studio.structure.column.main': 'Principal',
  'studio.structure.yes': 'Sim',
  'studio.structure.no': 'Não',
  'studio.structure.state.not-started': 'Não iniciada',
  'studio.structure.state.drafted': 'Rascunhada',
  'studio.structure.state.saved': 'Salva',
  'studio.structure.next': 'Está certo. Fazer o protótipo',
  'studio.structure.wait': 'Revise e salve a estrutura antes de fazer o protótipo.',
  'studio.structure.planned': 'planejado, {change}',
  'studio.structure.a.none': 'Responda isto no chat',
  'studio.structure.a.main': '{sections} ficam à mão; {first} vem primeiro.',
  'studio.structure.a.people': '{who}: {sections}',
  'studio.structure.a.screen': '{section} começa em {screen}',
  'studio.structure.a.planned': '{section} vai começar em {screen} (planejado, {change})',
};
export default messages;
