# CadernoAtlas.Web

Interface Web do [CadernoAtlas](../../README.md): uma aplicação React com
TypeScript e Vite que consome a [API do CadernoAtlas](../CadernoAtlas.Api/README.md)
para planejar a semana de estudos, gerenciar demandas, tarefas e sessões, e
organizar concursos e editais.

Este guia cobre tecnologias, organização interna, funcionalidades,
configuração, integração com a API, comandos, testes e CI do frontend. O
estado confirmado, as pendências e os critérios de conclusão da interface
ficam no [roadmap da interface Web](../../docs/roadmap-interface-web.md), e os
contratos consumidos ficam em [docs/endpoints.md](../../docs/endpoints.md).

## Tecnologias

Versões declaradas em `package.json` (faixas compatíveis, não versões exatas
instaladas):

- **React 19** e **ReactDOM 19** para a interface
- **TypeScript** em modo `strict`, com verificação por `tsc --noEmit`
- **Vite 8** com `@vitejs/plugin-react` para desenvolvimento e build
- **Bootstrap 5.3**, do qual somente o CSS é importado (em `src/main.tsx`),
  combinado aos estilos próprios organizados por responsabilidade:
  globais e tema em `src/styles/`, layout e navegação em `src/app/`,
  componentes compartilhados em `src/components/ui/` e arquivos CSS das
  funcionalidades com estilos próprios em `src/features/`
- **oxlint** para lint
- **Vitest** com **Testing Library** (React, user-event e jest-dom) e
  **jsdom** para os testes

Não há biblioteca de roteamento nem gerenciamento global de estado: a
navegação entre seções é estado React, e as chamadas à API são feitas com
`fetch` por um cliente próprio. A API exige autenticação por cookie; a Web
restaura a sessão na abertura, só monta as páginas de dados autenticado
e oferece tela de login e botão Sair. O
`package.json` não declara faixa de versões do Node.js (`engines`); o CI usa
Node.js 24.x, que é a referência para reproduzir o ambiente de validação.

## Funcionalidades disponíveis

A navegação tem sete seções. A seção inicial é o planejamento semanal.

### Acesso e sessão

- Sem sessão válida, a Web mostra só a tela de login (campos **E-mail** e
  **Senha**, botão **Entrar**), sem montar as páginas de dados. Credencial
  incorreta recebe a mensagem genérica “E-mail ou senha inválidos.”, sem
  revelar se a conta existe; excesso de tentativas (`429`) exibe a espera
  aproximada do `Retry-After` quando a API a informa.
- Com a sessão confirmada e o token antiforgery obtido, a área autenticada
  monta e a topbar exibe nome/e-mail e os botões **Trocar senha** e
  **Sair**. Recarregar a página restaura a sessão sem novo login; um
  `401` em operação protegida volta ao login com o aviso “Sua sessão
  expirou. Entre novamente.”.
- **Trocar senha** abre um diálogo com **Senha atual**, **Nova senha** e
  **Confirmar nova senha** (botões **Cancelar** e **Alterar senha**):
  a confirmação é conferida na interface, as senhas são limpas após
  falha e após sucesso, e a sessão continua ativa depois da troca.
  Excesso de tentativas (`429`) exibe a espera aproximada do
  `Retry-After` quando a API a informa, sem encerrar a sessão.
- Não há cadastro público nem recuperação de senha na Web: a troca
  exige conhecer a senha atual.

### Planejamento semanal

- Navegação entre semanas e resumo da semana (demandas ativas,
  disponibilidade total e demandas sem estimativa).
- Lista de prioridades na ordem definida pela API, sem recálculo no
  navegador.
- Cadastro de demanda a partir desta página.
- Painel de **disponibilidade** da semana exibida: visualização por dia com
  total e cadastro de novos horários dentro da semana. Disponibilidades não
  têm edição nem exclusão na interface (a API também só oferece consulta e
  cadastro).
- Prévia do planejamento gerada pela API, com atividades alocadas e não
  alocadas e seus motivos. Gerar a prévia não salva nada; confirmar cria as
  sessões planejadas. A prévia pode ser descartada, e mutações em demandas,
  tarefas ou disponibilidades a invalidam.

### Dashboard

Indicadores derivados das sessões de estudo: sessões planejadas, concluídas
na semana atual, tempo total planejado e próxima sessão, além da tabela de
sessões planejadas da semana e da distribuição por demanda.

### Demandas acadêmicas

- Listagem completa, incluindo demandas concluídas e canceladas, com filtros
  por situação, tipo, importância e prazo.
- Edição de demanda. O cadastro fica na página de planejamento, e não há
  exclusão de demanda na interface (a API preserva o histórico por situação).
- Gestão das **tarefas** de cada demanda: criar, editar e excluir com
  confirmação, respeitando as regras de ciclo de vida da API.

### Sessões de estudo

- Listagem com filtros por período e situação (`Planejada`, `Em andamento`,
  `Concluída`, `Cancelada`).
- Criação de sessão, com vínculo opcional a uma demanda e a uma tarefa.
- Detalhes e edição de sessões planejadas.
- Transições iniciar, concluir e cancelar conforme o estado, e exclusão de
  sessões planejadas com confirmação.

### Descobrir concursos

- Busca no catálogo externo por meio da API, com filtros por termo, UF,
  banca e escolaridade, paginação e metadados da fonte (licença, atribuição,
  datas de referência e links).
- Cartões com vagas, remuneração, taxa, escolaridade, datas de inscrição e
  de prova e links para a origem e para o edital ou página oficial.
- Indicação de concursos já importados e fluxo explícito de **revisão e
  importação**: os dados são conferidos e podem ser ajustados antes de
  importar; nada é importado automaticamente.
- Estado próprio de indisponibilidade quando a fonte externa está
  desabilitada ou fora do ar (a API responde `503` nesses casos).

### Meus concursos

- Busca local por nome, órgão ou banca, cadastro manual e edição de
  concursos, com detalhe mostrando a proveniência (origens externas com
  links, ou cadastro manual).
- Exclusão de concurso a partir dos detalhes, com confirmação que
  explica os efeitos em cascata: a remoção local alcança disciplinas,
  tópicos e subtópicos e os metadados de proveniência associados; o
  registro do catálogo externo de um concurso importado não é excluído.
  Resultado incerto de exclusão nunca é repetido automaticamente: a
  reconciliação consulta o concurso individualmente e as decisões de
  manter ou excluir novamente exigem nova consulta antes de executar,
  com acompanhamento somente em memória enquanto a página permanece
  montada.
- Sub-visão de **disciplinas do edital**, com cadastro, edição e exclusão.
- Dentro de cada disciplina, sub-visão de **tópicos e subtópicos** em árvore,
  com criação, edição, exclusão (incluindo descendentes) e status de estudo
  (`Pendente`, `Estudando`, `Estudado`, `Revisar`).
  Resultados incertos de exclusão e edição são acompanhados por tópico e
  resolvidos explicitamente (liberar a região protegida, usar os dados
  atuais do servidor ou reaplicar as alterações), sempre com nova
  consulta antes da decisão.

### Cadernos de estudo

- Seção independente **Cadernos de estudo**, com listagem na ordenação da
  API (título, descrição quando houver e data de criação), cadastro e
  edição com validação dos limites do contrato (título de 2 a 150
  caracteres após aparar espaços; descrição opcional de até 1000
  caracteres, enviada como `null` quando vazia) e exclusão com
  confirmação.
- Resultados incertos de cadastro, edição e exclusão nunca são repetidos
  automaticamente: o acompanhamento fica em memória enquanto a aplicação
  permanece montada (trocar de seção não o apaga; recarregar a página o
  encerra, sem cancelar a requisição original), e as decisões de usar os
  dados atuais, reaplicar alterações, manter o caderno ou excluir
  novamente exigem nova consulta antes de executar.
- Cada caderno oferece a ação **Abrir conteúdo**, que abre o workspace
  dentro da própria seção (sem nova opção de navegação nem URLs
  próprias): seções do caderno com cadastro, renomeação e exclusão com
  confirmação explicando a cascata sobre as anotações, usando a
  `quantidadeAnotacoes` retornada pela API. Ao selecionar uma seção, a
  Web lista os resumos das anotações e, ao selecionar uma anotação,
  consulta o detalhe sob demanda e apresenta o conteúdo formatado.
  Anotações podem ser criadas, editadas e excluídas no workspace: o
  editor visual (Tiptap) é o modo padrão, com barra de formatação, e
  a edição direta em Markdown em textarea monoespaçado continua
  disponível como alternativa; o formato persistido continua sendo
  Markdown (título aparado; limites em code points), rascunhos não
  salvos travam trocar de seção/anotação ou abrir outro caderno e
  cancelar com alterações pede confirmação. Voltar à listagem
  preserva a seleção e o acompanhamento de operações incertas de
  seção e de anotação, que seguem o mesmo padrão dos cadernos:
  nunca são repetidas automaticamente e exigem consulta e decisão
  explícita. A confirmação de exclusão do caderno avisa que seções
  e anotações também serão removidas. A leitura é formatada
  (react-markdown + remark-gfm, sem HTML arbitrário). Abrir ou
  alternar de modo sem editar preserva o Markdown original
  exatamente; editar no editor visual gera Markdown equivalente,
  com sintaxe normalizada, preservando imagens em Markdown (URL,
  texto alternativo, título e posição no texto; URL com protocolo
  perigoso não é renderizada; imagem dentro de link perde o link,
  com aviso no formulário). HTML arbitrário no conteúdo não é executado e
  bloqueia a edição visual da anotação (o conteúdo só é editado no
  modo Markdown, onde o original é mantido exatamente); nota de rodapé,
  entidade HTML nomeada (como `&copy;`) e subscrito com `~` único
  (como `H~2~O`) também não são preservados nessa regeneração: o
  formulário avisa quando o conteúdo usa essas construções, e o
  modo Markdown as mantém exatamente. Não há
  anexos, pastas, tags
  nem vínculo com concursos, disciplinas ou tópicos. Os registros são
  separados por proprietário na API, pela identidade autenticada
  (isolamento concluído e testado, E3): cada usuário só enxerga os
  próprios cadernos, seções e anotações. Não há interface de gestão de
  usuários, e o segundo usuário ainda não foi liberado. O fluxo foi validado de forma integrada
  em 14/12/2026, com a API apontada ao banco descartável de testes e a
  interface executada no navegador (criação, edição, persistência após
  recarregar e exclusões em cascata). Pendências conhecidas: revisão com
  teclado e leitor de tela reais, conferência de viewports reais, bundle
  sem lazy loading (cerca de 1,3 MB), título de nível 1 da anotação na
  hierarquia de cabeçalhos e carregamento de imagens externas
  referenciadas no Markdown.

### O que ainda não existe na Web

- Edição e exclusão de disponibilidades e exclusão de demandas.
- Cadastro público, recuperação de senha e gestão de contas: o acesso é
  só com a conta existente, pelo formulário de login, e a troca da
  própria senha fica no botão **Trocar senha** da topbar.
- URLs por seção: sem roteador, não há endereços próprios nem links diretos
  para cada seção; recarregar a página volta à seção inicial.

Em várias mutações, a interface trata explicitamente o resultado incerto
(quando a requisição pode ter sido aplicada, mas a resposta se perdeu):
antes de permitir repetir uma operação, ela reconcilia o estado com a API,
para não duplicar cadastros nem repetir exclusões já confirmadas. O
detalhamento desse comportamento e das pendências fica no
[roadmap da interface Web](../../docs/roadmap-interface-web.md).

## Organização interna

```text
CadernoAtlas.Web/
├── index.html            # Página base (pt-BR), monta src/main.tsx
├── package.json          # Dependências e comandos
├── vite.config.js        # Plugin React e proxy /api do dev server
├── vitest.config.js      # Testes: inclui tests/CadernoAtlas.Web.Tests
├── vitest.setup.js       # Setup do Testing Library (jest-dom)
├── tsconfig.json         # TypeScript strict, somente src/
├── public/               # Arquivos estáticos (favicon, ícones)
└── src/
    ├── main.tsx          # Entrada: Bootstrap CSS, StrictMode, #root
    ├── App.tsx           # Reexporta app/App
    ├── styles/           # Variáveis, global, tema Bootstrap, componentes e layout
    ├── apiClient.ts      # Cliente HTTP único (fetch, Problem Details, CSRF)
    ├── app/              # Shell, navegação e orquestração das páginas
    │   ├── App.tsx
    │   ├── AppLayout.tsx
    │   ├── navigation/   # Itens e componente de navegação
    │   └── useAppController.ts
    ├── pages/            # Uma página por seção da navegação
    ├── features/         # Funcionalidades por domínio
    │   ├── auth/           # Sessão: tipos, guarda, login, logout e troca de senha
    │   ├── availability/
    │   ├── contest-disciplines/
    │   ├── contest-discovery/
    │   ├── contest-management/
    │   ├── contest-topics/
    │   ├── demands/
    │   ├── planning/
    │   ├── shared/       # Estado de carga, resultados e travas
    │   ├── study-notebooks/
    │   └── study-sessions/
    ├── components/ui/    # Componentes genéricos de interface
    └── utils/            # Formatadores do planejamento
```

O padrão recorrente em `features/` é: painel e formulários em componentes,
regras de consulta e mutação em hooks `use*` e os tipos do contrato em um
arquivo próprio do domínio. As páginas de planejamento, demandas, sessões e
dashboard recebem estado do controlador em `app/useAppController.ts`; as
páginas de descoberta, gestão de concursos e cadernos de estudo
orquestram os próprios hooks.

## Configuração e integração com a API

Não há variáveis de ambiente nem arquivo `.env` do frontend: a integração é
fixa por configuração do Vite.

- Todas as chamadas usam caminhos relativos `/api/...`, por meio de
  `src/apiClient.ts` (`apiGet`, `apiPost`, `apiPut` e `apiDelete`, sobre
  `fetch`, sempre com `credentials: 'same-origin'`). Erros da API em
  Problem Details são convertidos em mensagens legíveis, preservando o
  código HTTP para os tratamentos específicos (por exemplo, o estado de
  indisponibilidade da descoberta).
- O cliente guarda o token antiforgery somente em memória
  (`fetchCsrfToken` busca `GET /api/auth/csrf`; `setCsrfToken` e
  `clearCsrfToken` ajustam o valor) e envia `X-CSRF-TOKEN` nas escritas,
  exceto no login, que é a única escrita sem token no servidor. Diante do
  `400` do antiforgery — ProblemDetails genérico com título
  `Bad Request`, sem `detail` e sem `errors` — ele renova o token e
  repete a escrita uma única vez; `400` de validação ou de domínio não é
  repetido. Um `401` em operação protegida avisa o callback registrado
  com `setUnauthorizedHandler` (uma vez, mesmo com requisições
  simultâneas); `401` nas rotas de autenticação e `403` não avisam,
  exceto na troca da própria senha (`POST /api/auth/trocar-senha`),
  que é operação da área autenticada: `401` nela avisa como sessão
  expirada, e a senha atual incorreta responde `400`.
  A camada de sessão (`src/features/auth/useAuthSession.ts`) chama
  `fetchCsrfToken` e registra o callback na abertura: ela consulta
  `GET /api/auth/me` e só libera a área autenticada depois do token;
  `401` no `/me` mostra a tela de login, erro de rede/`5xx` ou falha do
  `/csrf` com a sessão confirmada mostram erro recuperável com nova
  tentativa, e um `401` protegido no meio do uso volta ao login com o
  aviso de sessão expirada. O login (`POST /api/auth/login`) busca o
  `/csrf` antes de montar a área; o logout (`POST /api/auth/logout`)
  limpa sessão e token em `204` ou `401` e preserva a sessão, com aviso,
  em falha de rede. A troca da própria senha
  (`POST /api/auth/trocar-senha`) valida a senha atual no servidor,
  renova a sessão no sucesso e não exige novo login; o `429` do
  rate limiting da rota é mapeado com a espera do `Retry-After`
  para o diálogo, no mesmo padrão do login.
- Em desenvolvimento, `vite.config.js` configura o proxy do servidor do
  Vite: chamadas para `/api` são encaminhadas para
  `https://localhost:7130`, que é o endereço do perfil `https` da API. Os
  cookies de sessão e antiforgery são `Secure` e a API redireciona HTTP
  para HTTPS, então o perfil `http` não fecha o login pela Web. A opção
  `secure: false` do proxy aceita o certificado de desenvolvimento do
  ASP.NET Core, que o Node não reconhece como confiável; ela existe
  somente no bloco `server` do `vite.config.js`, ou seja, só no servidor
  de desenvolvimento — não entra no build de produção nem no
  `npm run preview`.
- Por isso, **o backend precisa estar iniciado** (perfil `https`, porta 7130)
  antes de usar a interface em desenvolvimento; sem ele, as telas não
  carregam nem salvam dados. A configuração e a execução da API estão no
  [guia da API](../CadernoAtlas.Api/README.md).
- O alvo do proxy é fixo no `vite.config.js`: apontar para outra API exige
  alterar esse arquivo, pois não há variável de ambiente para isso.
- O proxy vale somente para o servidor de desenvolvimento. O comando
  `npm run preview`, que serve o build de produção localmente, não tem proxy
  configurado, então as chamadas `/api` não alcançam o backend nesse modo.

## Como executar

Pré-requisitos: Node.js e npm (o CI usa Node.js 24.x) e a API em execução no
perfil `https`, em `https://localhost:7130`
(`dotnet run --project .\src\CadernoAtlas.Api --launch-profile https`, na
raiz do repositório). Se o certificado de desenvolvimento ainda não for
confiável na máquina, execute uma vez `dotnet dev-certs https --trust`.

Em `src/CadernoAtlas.Web`:

```powershell
npm ci
npm run dev
```

Abra o endereço exibido pelo Vite no terminal. `npm ci` faz a instalação
limpa a partir do `package-lock.json`, da mesma forma que o CI.

### Validação manual do login (navegador real)

Com a API no perfil `https` e a Web em `npm run dev`, o ciclo completo é
conferido pela interface, como usuário real:

1. Sem sessão (janela anônima ou cookies limpos), abra o endereço do
   Vite: a Web mostra a tela de login (**E-mail**, **Senha**, **Entrar**),
   sem navegação nem dados; na aba Rede, só `/api/auth/me` responde
   `401` e nenhuma consulta de dados é disparada.
2. Entre com uma senha incorreta: a mensagem é “E-mail ou senha
   inválidos.”, a senha é limpa e o e-mail permanece.
3. Entre com as credenciais corretas: a área autenticada monta, os dados
   carregam e a topbar exibe nome/e-mail e o botão **Sair**. Em
   Aplicativo > Cookies, `CadernoAtlas.Auth` e `CadernoAtlas.Antiforgery`
   estão na origem da Web, marcados `Secure` e `HttpOnly`.
4. Recarregue a página: a sessão é restaurada sem novo login. Faça uma
   escrita qualquer (por exemplo, cadastrar uma disponibilidade) para
   confirmar o token antiforgery.
5. Clique em **Trocar senha**, informe a senha atual incorreta e uma
   nova senha: o diálogo mostra “A senha atual está incorreta.” e limpa
   as senhas. Repita com a senha atual correta: “Senha alterada.”,
   feche o diálogo e continue usando o sistema sem novo login;
   recarregue a página e a sessão continua ativa.
6. Clique em **Sair**: a Web volta à tela de login, sem aviso de sessão
   expirada e sem montar as páginas de dados. Entre com a senha antiga:
   “E-mail ou senha inválidos.”; com a nova, o acesso funciona.
7. Se o passo 3 mostrar erro de rede ou o cookie não for gravado, o
   navegador pode não aceitar cookie `Secure` na origem HTTP de
   `localhost`; nesse caso, servir também a Web em HTTPS é a alternativa
   a avaliar, em vez de enfraquecer o cookie.

## Comandos

Todos os comandos são executados em `src/CadernoAtlas.Web` e correspondem
aos scripts reais do `package.json`:

| Comando | O que faz |
|---|---|
| `npm run dev` | Inicia o servidor de desenvolvimento do Vite (com proxy `/api`). |
| `npm start` | Equivalente a `npm run dev` (ambos executam `vite`). |
| `npm run build` | Verifica os tipos (`npm run typecheck`) e gera o build de produção com o Vite. |
| `npm run typecheck` | Executa `tsc --noEmit` sobre `src/` (os testes `.jsx` ficam fora dessa verificação). |
| `npm run lint` | Executa o oxlint. |
| `npm run preview` | Serve localmente o build de produção (sem proxy para a API). |
| `npm test` | Executa o Vitest em modo de observação (watch). |
| `npm run test:run` | Executa a suíte de testes uma única vez, como no CI. |

## Testes

Os testes da Web **não ficam dentro deste projeto**: eles estão em
`tests/CadernoAtlas.Web.Tests`, na raiz do repositório, organizados por área
(autenticação, disponibilidade, demandas, tarefas, planejamento, sessões,
descoberta, gestão de concursos, disciplinas, tópicos e hooks), com helpers
compartilhados em `tests/CadernoAtlas.Web.Tests/helpers`.

A configuração em `vitest.config.js`:

- inclui os arquivos `*.test.{js,jsx}` de `tests/CadernoAtlas.Web.Tests`;
- usa `jsdom` como ambiente padrão, com `vitest.setup.js` carregando os
  matchers do jest-dom; testes de lógica pura sem DOM podem declarar o
  ambiente `node` no próprio arquivo (é o caso do teste da árvore de
  tópicos);
- executa os arquivos sem paralelismo entre eles (`fileParallelism: false`),
  com `pool: 'vmThreads'` reutilizando o ambiente por worker e contexto novo
  por arquivo, e limpa os mocks entre testes; como o ambiente é reutilizado,
  cada teste deve limpar `sessionStorage`, mocks e listeners que criar;
- resolve React e Testing Library a partir deste projeto, mesmo com os
  testes fora dele.

Os testes usam Vitest com Testing Library (React e user-event), simulando as
respostas da API; eles não exigem o backend em execução. Para rodar a suíte
uma vez, como no CI:

```powershell
npm run test:run
```

A estrutura detalhada da suíte e a regra para testes novos (lógica pura sem
DOM, mutação e reconciliação no hook, fluxo no componente e integração
somente quando a interação entre camadas é a garantia) estão registradas no
[roadmap da interface Web](../../docs/roadmap-interface-web.md). Este guia
não afirma contagens nem resultados de testes: eles só devem ser registrados
a partir de uma execução verificável.

## Integração contínua

O workflow `.github/workflows/node.js.yml` ("Frontend CI") roda em push de
qualquer branch, em pull requests para a `main` e manualmente
(`workflow_dispatch`), com permissão somente de leitura do repositório.

O job executa em `ubuntu-latest`, com Node.js 24.x e cache do npm, usando
`src/CadernoAtlas.Web` como diretório de trabalho:

1. `npm ci` — instalação limpa a partir do `package-lock.json`;
2. `npm run test:run` — suíte de testes;
3. `npm run lint` — oxlint;
4. `npm run build` — verificação de tipos e build de produção.

Não há etapa de publicação ou implantação: o CI apenas valida o frontend. O
backend tem workflow próprio, descrito no
[guia da API](../CadernoAtlas.Api/README.md).

## Referências

- [README principal](../../README.md) — visão geral da plataforma e execução
  integrada.
- [Guia da API](../CadernoAtlas.Api/README.md) — backend que esta interface
  consome, incluindo como iniciá-lo.
- [Roadmap da interface Web](../../docs/roadmap-interface-web.md) — estado
  confirmado, pendências, estrutura de testes e critérios de conclusão.
- [Endpoints da API](../../docs/endpoints.md) — contratos consumidos pela
  interface.
- [Índice da documentação](../../docs/README.md) — fonte oficial de cada
  assunto.
