import type { Messages } from '@buffcore/i18n';

const messages: Messages = {
  'studio.structure.surface.question': 'Qual superfície vem primeiro?',
  'studio.structure.surface.help':
    'As primeiras telas são desenhadas para ela; a outra deriva delas.',
  'studio.structure.surface.desktop': 'Desktop',
  'studio.structure.surface.desktopHelp': 'As pessoas usam mais numa mesa, em uma tela larga.',
  'studio.structure.surface.phone': 'Celular',
  'studio.structure.surface.phoneHelp': 'As pessoas usam mais em movimento, com uma mão.',
  'studio.structure.surface.first':
    'Faça primeiro o rascunho da estrutura; depois escolha qual superfície vem primeiro.',
  'studio.comp.title': 'O visual, em três telas',
  'studio.comp.intro':
    'As três telas que definem o visual, em largura total, ao lado das referências que a marca escolheu. Aprove o visual e o agente desenha cada cena a partir dele.',
  'studio.comp.desktop': 'Desenhado para desktop, {width} px de largura.',
  'studio.comp.phone': 'Desenhado para celular, {width} px de largura.',
  'studio.comp.reference': 'Referência {n}',
  'studio.comp.noReference':
    'Ainda não há imagem de referência: design/references.md não indica nenhuma para esta tela.',
  'studio.comp.noPicture': 'Esta tela ainda não tem imagem: o agente tira um snapshot do comp.',
  'studio.comp.approve': 'Aprovar o visual',
  'studio.comp.change': 'Diga no chat o que mudar; o agente redesenha as três.',
  'studio.comp.approved': 'O visual está aprovado.',
  'studio.comp.approvedBy': 'Aprovado por {by}. Cada cena é desenhada para combinar com ele.',
  'studio.comp.open': 'Ver o visual',
  'studio.comp.back': 'Voltar ao app',
  'studio.comp.sample.notes': 'Suas notas',
  'studio.comp.sample.write': 'Escrever uma nota',
  'studio.comp.sample.settings': 'Configurações',
};
export default messages;
