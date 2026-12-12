<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>BUFFAPE · FULL STACK · SEM LOCK-IN</b></sub>

# A alternativa open source ao Lovable, Bolt e Replit.

### Crie apps bonitos e prontos para produção em semanas, não em meses.

Dê ao Claude Code, ao Codex ou a qualquer um dos outros 18 agentes de programação uma stack completa para construir: apps para web, iPhone e Android, seu site, documentação e blog, e um painel de administração para operar tudo. Uma única base de código TypeScript. Tudo seu.

<table>
<tr>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS e Android</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/content-dark.svg"><img src=".github/readme/icons/content-light.svg" width="36" height="36" alt=""></picture><br><b>Site, docs e blog</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Painel de administração</b></td>
<td align="center" width="150"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Seus próprios servidores</b></td>
</tr>
</table>

**Seus agentes. Seu código. Seus dados. Suas regras.**

[Site](https://buffape.com) · [Início rápido](#início-rápido) · [Documentação](docs/README.md) · [Exemplo: Reach](https://github.com/buffape/reach) · [Discussões](https://github.com/buffape/buffape/discussions)

[English](README.md) · [中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · Português · [Türkçe](README.tr.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![Licença](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="O estúdio construindo um pequeno app de aulas particulares em seis passos: o brief, o plano com sua primeira mudança, o visual em três telas ao lado dos concorrentes que ele estudou, testar o protótipo aprovado, construir a partir dele, e um lançamento que espera por uma pessoa.">
</picture>

Este repositório é o construtor de apps completo: o estúdio, a CLI `ape`, o console de administração e os pacotes. Seu agente começa pelas peças que todo app precisa, não por uma pasta vazia.

## O que você aprova é o que vai para produção

- **Pesquisado:** seu agente estuda os apps que seus clientes usam hoje e mostra o seu visual ao lado deles.
- **Funcionando:** o protótipo é o próprio app, rodando com dados de exemplo, com o modelo de dados que ele vai guardar.
- **Fiel:** o build entrega exatamente as telas que você aprovou.

[Como o protótipo funciona →](docs/PROTOTYPE.md) (em inglês)

## Por que BuffApe

- **Nenhum código para escrever.** Diga o que você quer com suas palavras; seus agentes planejam, projetam, constroem e testam.
- **Piloto automático, ou você no comando.** Deixe seus agentes trabalharem sozinhos até uma mudança testada e mesclada, ou aprove cada passo você mesmo. Você aprova o plano, e lançamentos e dinheiro sempre esperam por você.
- **Um ciclo de desenvolvimento pronto para empresas por baixo.** Cada mudança é planejada, testada e revisada antes do merge, com um protótipo antes de qualquer tela nova, e depois vai para staging e produção com health checks, backups e rollback.

O que [nenhum dos dez construtores de apps com IA que comparamos](https://buffape.com/compare), entre eles Lovable, Bolt, Replit e v0, oferece:

- **Apps para web, iPhone e Android com um console de administração**, a partir de um único código: pessoas, papéis, login em duas etapas, um log de auditoria, uma caixa de suporte, pagamentos e traduções.
- **O construtor completo, de graça no seu próprio computador.** Open source sob Apache-2.0, sem nada para alugar.
- **Seu próprio plano de IA.** Claude Code, Codex, GitHub Copilot ou qualquer um dos vinte agentes de programação, no plano que você já paga, não nos créditos de um construtor. O BuffApe nunca pede o seu login da IA.

## Início rápido

Você precisa do Node 24.16 ou mais recente, pnpm 9 (`npm install -g pnpm@9`), Git e Docker rodando.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Depois, `pnpm ape ui` abre o estúdio. Agentes usam `npm create --yes @buffcore@latest my-app -- --json`, que responde com uma linha de JSON e os próximos comandos.

**Status:** pré-lançamento, na versão 0.8. Funciona de ponta a ponta, e ainda muda entre versões; as notas de atualização e os problemas conhecidos de cada versão estão no [changelog](CHANGELOG.md).

## O que vem incluído

- **As peças que todo app precisa.** Login e papéis, pagamentos, e-mail, armazenamento de arquivos, jobs em segundo plano e um console de administração, com login, telas de conta e e-mails em nove idiomas.
- **Use só o que você precisa.** Os recursos ficam desligados até que seu plano os ligue, e o que está desligado fica fora do seu build.
- **Faça deploy no seu próprio servidor.** `ape server setup` prepara um servidor Ubuntu limpo, e `ape deploy` publica nele.

### Construa com o agente que você já adora

Use o agente de que você gosta e que já paga, e troque quando sair um melhor, sem mexer no seu código. Ou dê a cada tarefa o seu próprio agente: um planeja, outro constrói e um terceiro revisa o trabalho.

<p>
  <a href="https://code.claude.com/docs"><kbd><img src=".github/readme/agents/claude.png" width="16" height="16" valign="middle" alt=""> Claude Code</kbd></a> &nbsp;
  <a href="https://developers.openai.com/codex/cli"><kbd><img src=".github/readme/agents/codex.png" width="16" height="16" valign="middle" alt=""> Codex</kbd></a> &nbsp;
  <a href="https://opencode.ai/docs"><kbd><img src=".github/readme/agents/opencode.png" width="16" height="16" valign="middle" alt=""> OpenCode</kbd></a> &nbsp;
  <a href="https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server"><kbd><img src=".github/readme/agents/copilot.png" width="16" height="16" valign="middle" alt=""> GitHub Copilot CLI</kbd></a> &nbsp;
  <a href="https://antigravity.google/docs/cli/acp/"><kbd><img src=".github/readme/agents/antigravity.png" width="16" height="16" valign="middle" alt=""> Antigravity</kbd></a> &nbsp;
  <a href="https://geminicli.com/docs/get-started/authentication/"><kbd><img src=".github/readme/agents/gemini.png" width="16" height="16" valign="middle" alt=""> Gemini CLI</kbd></a> &nbsp;
  <a href="https://docs.grok.com/build/cli/headless-scripting#acp"><kbd><img src=".github/readme/agents/grok.png" width="16" height="16" valign="middle" alt=""> Grok Build</kbd></a> &nbsp;
  <a href="https://github.com/tao12345666333/amp-acp"><kbd><img src=".github/readme/agents/amp.png" width="16" height="16" valign="middle" alt=""> Amp</kbd></a> &nbsp;
  <a href="https://cline.bot/cli"><kbd><img src=".github/readme/agents/cline.png" width="16" height="16" valign="middle" alt=""> Cline</kbd></a> &nbsp;
  <a href="https://kilo.ai/docs/cli"><kbd><img src=".github/readme/agents/kilo.png" width="16" height="16" valign="middle" alt=""> Kilo Code</kbd></a> &nbsp;
  <a href="https://block.github.io/goose/"><kbd><img src=".github/readme/agents/goose.png" width="16" height="16" valign="middle" alt=""> Goose</kbd></a> &nbsp;
  <a href="https://kiro.dev/docs/cli/acp/"><kbd><img src=".github/readme/agents/kiro.png" width="16" height="16" valign="middle" alt=""> Kiro CLI</kbd></a> &nbsp;
  <a href="https://qwenlm.github.io/qwen-code-docs/en/users/integration-zed/"><kbd><img src=".github/readme/agents/qwen.png" width="16" height="16" valign="middle" alt=""> Qwen Code</kbd></a> &nbsp;
  <a href="https://moonshotai.github.io/kimi-code/en/reference/kimi-acp.html"><kbd><img src=".github/readme/agents/kimi.png" width="16" height="16" valign="middle" alt=""> Kimi Code</kbd></a> &nbsp;
  <a href="https://docs.augmentcode.com/cli/acp"><kbd><img src=".github/readme/agents/auggie.png" width="16" height="16" valign="middle" alt=""> Auggie</kbd></a> &nbsp;
  <a href="https://docs.factory.com/droid-cli/quickstart"><kbd><img src=".github/readme/agents/droid.png" width="16" height="16" valign="middle" alt=""> Factory Droid</kbd></a> &nbsp;
  <a href="https://docs.qoder.com/cli/acp"><kbd><img src=".github/readme/agents/qoder.png" width="16" height="16" valign="middle" alt=""> Qoder CLI</kbd></a> &nbsp;
  <a href="https://www.codebuddy.cn/cli/"><kbd><img src=".github/readme/agents/codebuddy.png" width="16" height="16" valign="middle" alt=""> CodeBuddy Code</kbd></a> &nbsp;
  <a href="https://dev.meta.ai/docs/muse-code"><kbd><img src=".github/readme/agents/muse.png" width="16" height="16" valign="middle" alt=""> Muse Code</kbd></a> &nbsp;
  <a href="https://docs.mistral.ai/vibe/code/use-vibe-in-other-ides"><kbd><img src=".github/readme/agents/vibe.png" width="16" height="16" valign="middle" alt=""> Mistral Vibe</kbd></a>
</p>

Claude Code, Codex e OpenCode rodam diretamente; os outros dezessete rodam pelo protocolo aberto Agent Client Protocol (ACP). Nós mesmos testamos o Claude Code, o Codex e o Antigravity, e o estúdio diz com clareza quais dos outros ainda não testamos. Por enquanto, o piloto automático roda no Claude Code, no Codex ou no OpenCode. [Configure seu agente →](docs/BUILD_WITH_YOUR_AGENT.md) (em inglês)

### Seu site, blog e documentação, tocados pelo seu agente

Adicione landing pages, um blog e documentação com a cara do seu app, guardados no banco de dados dele: `ape add @buffcore/site`, `@buffcore/blog` ou `@buffcore/docs`. Construa com o seu agente. Depois, toque tudo com o seu agente.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="Riverbend Dental, um produto de exemplo, com o próprio visual: a landing page de uma campanha de primavera, um post do blog e a documentação de ajuda.">
</picture>

- **Cada página com a sua marca.** Seu agente projeta os blocos e os modelos uma vez. Cada página, post e documento é montado com eles.
- **Publique sem fazer deploy.** Escreva, agende e publique pelo painel de administração, com a aprovação de um editor quando você quiser e cada versão no histórico.
- **Toque tudo de qualquer agente.** Peça ao seu para escrever um post, corrigir um documento ou lançar a página de uma campanha, pelo MCP do seu próprio app, só com as permissões que você der.
- **Fácil de encontrar.** Páginas rápidas renderizadas no servidor, em todos os idiomas que o seu app fala, com sitemaps, cards de compartilhamento e RSS, e documentação que as ferramentas de IA leem em Markdown e `llms.txt`.

## Sobre o que ele roda

Uma stack TypeScript moderna de ponta a ponta, feita para crescer do seu primeiro usuário até tráfego real sem reescrever nada.

| Camada | O quê |
|---|---|
| **Linguagem** | TypeScript (strict) no Node.js 24 LTS, do banco de dados ao celular |
| **API** | Fastify 5, com schemas Zod 4 compartilhados pelo servidor e seus clientes, e uma especificação OpenAPI gerada a partir deles |
| **Tempo real** | WebSockets em quantas instâncias da API você rodar: o Redis 8 entrega cada mensagem à instância que mantém o socket, sem nada perdido ou duplicado |
| **Dados** | PostgreSQL 18, com pgvector para embeddings e busca full-text nativa; migrations do MikroORM 7, up e down |
| **Jobs em segundo plano** | Uma fila no Postgres (`SKIP LOCKED`): um job é commitado junto com a escrita que o gerou, e vários workers o compartilham com segurança |
| **Apps** | Expo e React Native com React 19: um único código para iOS, Android e web. O console de administração é React e Vite |
| **Login** | Better Auth: passkeys, autenticação em dois fatores, Apple e Google, e OAuth 2.1 para outros apps e agentes de IA via MCP |
| **Arquivos** | Qualquer armazenamento compatível com S3 |
| **IA** | Um módulo `ai` para toda chamada a modelos, com Anthropic, OpenAI e Google por trás; trocar de modelo é uma configuração |
| **Em produção** | Docker e Caddy, com HTTPS, em qualquer servidor Linux; health checks, logs estruturados, backups e rollback incluídos |

Cada provedor fica atrás de uma interface, então nada prende você, e tudo roda em um servidor que é seu.

## Rode o projeto

| Endereço | O quê |
|---|---|
| `http://127.0.0.1:4400` | A API, e os e-mails de desenvolvimento em `/dev/emails` |
| `http://127.0.0.1:4401` | O console de administração. Entre como `owner@example.test` / `owner-dev-password` |
| `http://127.0.0.1:4402` | O app web. Entre como `member@example.test` / `member-dev-password` |
| `http://127.0.0.1:4410` | O estúdio, com `pnpm ape ui` |

São contas de exemplo, só para desenvolvimento. Para construir com um agente, faça login nele no seu computador primeiro: `claude auth login`, `codex login` ou [qualquer um dos vinte](docs/BUILD_WITH_YOUR_AGENT.md). Depois siga o [guia de primeiros passos](docs/GETTING_STARTED.md) ou construa um primeiro recurso com o [tutorial](docs/TUTORIAL.md) (em inglês).

## Feito com BuffApe

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="A caixa de entrada compartilhada do BuffApe Reach, a partir do seu protótipo, com dados de exemplo.">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** é e-mail para fundadores e equipes pequenas: uma caixa de entrada compartilhada, novidades para quem se cadastrou, e uma IA que organiza e escreve rascunhos. Estamos construindo com o BuffApe, em público. O protótipo dele é o mesmo app, com 925 cenas, cada uma conferida no tema claro e no escuro; seus [registros de exemplo](https://github.com/buffape/reach/tree/main/prototype/data) são o modelo de dados que o build segue.

## Qual é a pegadinha?

Não tem. O BuffApe é gratuito e open source sob Apache-2.0. O BuffApe Cloud, que vem mais adiante, é o BuffApe rodado por nós, para quem prefere não cuidar de servidores. O BuffApe continua gratuito e aberto de qualquer jeito.

## O que vem por aí

O que vamos construir a seguir, nesta ordem. Tudo chega aqui, gratuito sob Apache-2.0.

<sub><b>A SEGUIR</b></sub>

### Projete seu site do jeito que você projeta seu app

Seu agente estuda os sites que seus clientes visitam, prepara suas landing pages, blog e documentação com a cara do seu app ao lado deles, e você aprova tudo no estúdio antes de qualquer coisa ir ao ar.

<sub><b>DEPOIS</b></sub>

### Mais para o seu site e a sua documentação

- **Formulários** com proteção contra spam, enviados para o seu e-mail.
- **Importações:** posts do WordPress, Ghost e Substack, documentação do Mintlify, Docusaurus e GitBook.
- **Uma referência de API interativa,** gerada a partir das rotas do seu próprio app.
- **Versões da documentação,** uma para cada versão lançada.

<sub><b>PLANEJADO</b></sub>

### Workflows: automatize o trabalho em volta do seu app

Descreva uma tarefa em uma frase: acompanhar concorrentes, pesquisar leads, testar seu cadastro a cada nova versão. Seu agente monta o workflow, testa com dados reais e pergunta antes de ativá-lo.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="O teste de um workflow com dados reais, do protótipo com dados de exemplo: o grafo acende passo a passo, 14 itens esperam por uma pessoa e um passo de IA mostra suas configurações, o que produziu, quanto tempo levou e quanto custou.">
</picture>

- **Os resultados chegam ao seu app,** nas tabelas, gráficos e telas dele, não no painel de outra ferramenta.
- **Manual até você confiar.** Qualquer passo pode esperar o seu sim. Quando as execuções provarem, você deixa ele rodar sozinho.
- **Cada execução à vista:** o que cada passo leu e produziu, quanto tempo levou e quanto custou, dentro dos limites de gasto que você definir.

Dê uma estrela no repositório para acompanhar, ou conte para a gente o que você construiria a seguir nas [Discussões](https://github.com/buffape/buffape/discussions/categories/ideas).

## Documentação

A documentação está em inglês: [o processo](docs/PROCESS.md), [o protótipo](docs/PROTOTYPE.md), [a arquitetura](docs/ARCHITECTURE.md), [recursos e módulos](docs/FEATURES.md), [extensões](docs/EXTENSIONS.md), [o estúdio](docs/WORKBENCH.md), [construir com o seu agente](docs/BUILD_WITH_YOUR_AGENT.md) e [versões e atualizações](docs/RELEASES_AND_UPGRADES.md). [Toda a documentação](docs/README.md) · Para agentes: [llms.txt](llms.txt)

## Como contribuir

Somos uma equipe pequena, com pouco tempo para revisar. Correções pequenas são bem-vindas. Para um recurso novo, abra primeiro uma [discussão](https://github.com/buffape/buffape/discussions/categories/ideas), para que ninguém perca trabalho. Assine seus commits (`git commit -s`). O [CONTRIBUTING.md](CONTRIBUTING.md) tem o setup e as regras. Dúvidas vão para as [Discussões](https://github.com/buffape/buffape/discussions) ou o [Discord](https://discord.gg/5fwtff8hAX).

Quer uma ajuda para começar? [Agende uma call de setup gratuita](https://buffape.com/call) e a gente configura com você.

## Segurança

Reporte vulnerabilidades em particular, nunca em uma issue pública: veja o [SECURITY.md](SECURITY.md).

## Licença

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Marcas e forks

A licença cobre o código, não os nomes. "BuffApe" e a marca do macaco são marcas do BuffApe. Faça forks à vontade, e dê ao seu fork um nome próprio: [TRADEMARK.md](TRADEMARK.md).
