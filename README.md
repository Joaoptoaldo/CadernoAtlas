# CadernoAtlas

O **CadernoAtlas** é uma plataforma de organização e planejamento acadêmico
adaptativo, composta por uma API REST em ASP.NET Core e uma interface Web em
React. O sistema centraliza demandas acadêmicas, tarefas, disponibilidades e
sessões de estudo, e transforma essas informações em um planejamento semanal
determinístico e explicável, sem presumir disponibilidade ilimitada do
estudante.

Além do planejamento acadêmico, a plataforma contempla a organização de
concursos públicos: descoberta em catálogo externo, importação explícita de
dados revisados com proveniência preservada, gestão de concursos e estruturação
do edital em disciplinas e tópicos hierárquicos.

O projeto está em desenvolvimento e também serve como estudo contínuo de
engenharia de software: modelagem relacional, contratos HTTP, regras de ciclo
de vida, testes automatizados e tratamento cuidadoso de operações com
resultado incerto na interface.

## O que a plataforma faz hoje

### Planejamento acadêmico

- **Demandas acadêmicas** (provas, trabalhos, APG, TCC e outros tipos) com
  prazo, importância, esforço estimado opcional e situação. Demandas não são
  excluídas fisicamente: o histórico é preservado por meio das situações,
  incluindo o cancelamento.
- **Tarefas de demanda**, que dividem uma demanda em ações menores ordenadas,
  com regras de ciclo de vida que impedem concluir uma demanda com tarefas
  ainda abertas e bloqueiam alterações em tarefas de demandas finalizadas.
- **Priorização determinística e explicável** das demandas ativas, ordenadas
  por faixa de urgência, prazo, importância e situação, sempre acompanhadas de
  uma justificativa legível. A data de referência é calculada no fuso horário
  configurado na API (`America/Sao_Paulo` por padrão).
- **Disponibilidades de estudo**: janelas de tempo por data, com validação de
  horário e prevenção de sobreposição.
- **Sessões de estudo** com ciclo de vida próprio (`Planejada`,
  `EmAndamento`, `Concluida`, `Cancelada`), cálculo da duração real ao
  concluir ou cancelar uma sessão iniciada e vínculo opcional e exclusivo a
  uma demanda ou a uma tarefa. Sessões ativas não podem se sobrepor; essa
  garantia é reforçada por uma restrição no PostgreSQL.
- **Planejamento semanal** em duas etapas: uma prévia calculada pela API, sem
  persistência, que informa atividades alocadas e não alocadas com os motivos;
  e a confirmação explícita, que revalida a proposta e cria as sessões
  planejadas de forma transacional. A interface não recalcula prioridades nem
  alocações: o servidor é a fonte de verdade do planejamento.

### Concursos públicos

- **Descoberta de concursos externos** em catálogo de terceiros, com filtros
  por termo, UF, banca e escolaridade, paginação e metadados da fonte
  (licença, atribuição e datas de referência). A integração é **desabilitada
  por padrão** e precisa ser ativada por configuração; enquanto desabilitada,
  os endpoints de descoberta e importação respondem `503`.
- **Importação explícita e revisada**: nenhum concurso é importado
  automaticamente. O usuário revisa os dados antes de importar, e a origem
  externa fica registrada como proveniência do concurso. A importação cria o
  concurso e sua origem; ela não importa disciplinas nem tópicos do edital.
- **Gestão de concursos**, com cadastro manual, edição e consulta de
  proveniência (cadastros manuais têm lista de origens vazia, e a edição
  preserva as origens existentes).
- **Disciplinas do edital** vinculadas a cada concurso, com ordenação.
- **Tópicos e subtópicos hierárquicos** do edital, com status de estudo
  (`Pendente`, `Estudando`, `Estudado`, `Revisar`), validação contra ciclos e
  garantia de que o tópico pai pertence à mesma disciplina.

### Cadernos de estudo

- **Gestão de cadernos de estudo** em seção própria da Web, com consulta,
  cadastro, edição e exclusão com confirmação sobre o CRUD da API.
- **Conteúdo interno dos cadernos na API**, cada caderno possui seções e cada seção possui
  anotações em Markdown, com CRUD completo nas rotas aninhadas
  `/api/cadernos/{cadernoId}/secoes` e
  `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes`, exclusão em
  cascata e contratos em [docs/endpoints.md](docs/endpoints.md). A Web
  expõe esse conteúdo no workspace da seção de cadernos: gestão de
  seções e gestão de anotações com editor visual (Tiptap) como modo padrão, com edição direta em
  Markdown em textarea monoespaçado como alternativa e leitura formatada; o
  formato persistido continua sendo Markdown
  das anotações, preservando o conteúdo exatamente como digitado e
  imagens em Markdown ao editar no visual (imagem dentro de link
  perde o link, com aviso no formulário); nota de rodapé, entidade
  HTML nomeada e subscrito com `~` único só são preservados no modo
  Markdown, com aviso no formulário. Não há anexos nem vínculo
  com concursos, disciplinas ou tópicos. O fluxo completo foi validado de
  forma integrada (API, PostgreSQL real no banco descartável de testes e
  Web no navegador) em 14/12/2026; teclado, leitor de tela e viewports
  reais seguem pendentes de revisão.

## Arquitetura

```text
┌────────────────────────────┐        ┌─────────────────────────────┐
│  CadernoAtlas.Web          │        │  CadernoAtlas.Api           │
│  React + TypeScript + Vite │  /api  │  ASP.NET Core (controllers) │
│                            ├───────►│  serviços de domínio        │
│  páginas, features, hooks  │  proxy │  Entity Framework Core      │
└────────────────────────────┘  Vite  └──────────────┬──────────────┘
                                                     │ Npgsql
                                          ┌──────────▼──────────┐
                                          │     PostgreSQL      │
                                          └─────────────────────┘

        Integração opcional (desabilitada por padrão):
        API ──► catálogo externo de concursos (Vagalix)
```

- A **API** concentra as regras de negócio e é a fonte de verdade dos dados e
  do planejamento. Os controllers cuidam do HTTP, da validação de entrada e
  da coordenação; regras determinísticas (priorização, alocação semanal,
  assinatura da proposta) vivem em serviços. O planejamento semanal e as
  sessões de estudo têm serviços de aplicação próprios
  (`PlanejamentoSemanalService` e `SessaoEstudoService`, com interfaces em
  `Interfaces/`), extraídos dos controllers sem mudar os contratos HTTP
  (PRs #50 e #51); a classificação de erros do PostgreSQL e o mapeamento de
  resposta de sessão são compartilhados entre eles (PR #52).
- A **Web** consome a API por caminhos relativos `/api/...`. Em
  desenvolvimento, o Vite faz proxy dessas chamadas para a API local, então o
  backend precisa estar iniciado para a interface funcionar. A API exige
  sessão por cookie e token antiforgery nas escritas; o cliente HTTP da Web
  já guarda o token em memória, envia `X-CSRF-TOKEN`, renova e repete uma
  vez diante do `400` do antiforgery e avisa `401` de operação protegida.
  A guarda de sessão restaura a sessão na abertura (`GET /api/auth/me` +
  `/api/auth/csrf`) e só monta as páginas de dados autenticado; sem sessão
  válida, a Web mostra a tela de login (erro genérico no `401`, espera
  aproximada no `429`), e a área autenticada exibe nome/e-mail e o botão
  Sair na topbar.
- A **autenticação** da API usa cookie do ASP.NET Core Identity. O login é
  explícito (`POST /api/auth/login`), não há cadastro público, e as operações
  de escrita também exigem o token antiforgery de `GET /api/auth/csrf`.
- O **PostgreSQL** é o banco principal, acessado via Entity Framework Core e
  provedor Npgsql. Parte das garantias de integridade (como a não
  sobreposição de sessões ativas) é imposta também no banco.
- A **integração com o catálogo externo** é isolada atrás de um provedor
  próprio e só é acionada nos endpoints de descoberta e importação.

## Tecnologias

| Componente | Tecnologias |
|---|---|
| API (`src/CadernoAtlas.Api`) | .NET 10, ASP.NET Core Web API (controllers), Entity Framework Core 10, Npgsql, OpenAPI nativo, Problem Details (RFC 7807), health checks |
| Web (`src/CadernoAtlas.Web`) | React 19, TypeScript, Vite 8, Bootstrap 5.3 (CSS), oxlint |
| Banco de dados | PostgreSQL (o CI provisiona a versão 16) |
| Testes da API | xUnit, `Microsoft.AspNetCore.Mvc.Testing`, SQLite em memória e categoria específica para PostgreSQL real |
| Testes da Web | Vitest, Testing Library (React, user-event e jest-dom) e jsdom |
| Integração contínua | GitHub Actions: workflows separados para .NET e para o frontend |

As versões exatas das dependências ficam nos arquivos de projeto
(`CadernoAtlas.Api.csproj`, `CadernoAtlas.Api.Tests.csproj` e
`src/CadernoAtlas.Web/package.json`); este README resume apenas as principais.

## Estrutura do repositório

```text
CadernoAtlas/
├── CadernoAtlas.slnx               # Solução .NET (API + testes da API)
├── src/
│   ├── CadernoAtlas.Api/           # Backend ASP.NET Core
│   │   └── README.md               # Guia específico da API
│   └── CadernoAtlas.Web/           # Frontend React + Vite
│       └── README.md               # Guia específico da Web
├── tests/
│   ├── CadernoAtlas.Api.Tests/     # Testes da API (xUnit)
│   └── CadernoAtlas.Web.Tests/     # Testes da Web (Vitest)
├── docs/                           # Documentação complementar
│   └── README.md                   # Índice oficial da documentação
├── scripts/
│   └── backup/                     # Backup, restauração ensaiada e retenção
├── AGENTS.md                       # Instruções para agentes de IA
└── LICENSE                         # Licença MIT
```

A solução `CadernoAtlas.slnx` contém apenas os projetos .NET. O frontend é um
projeto Node independente, com seus próprios comandos e workflow de CI, e os
testes da Web ficam fora da pasta do frontend, em
`tests/CadernoAtlas.Web.Tests`.

## Como executar localmente

### Pré-requisitos

- [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0)
- Node.js e npm (o CI do frontend usa Node.js 24.x; o `package.json` não
  declara uma faixa de versões suportadas)
- PostgreSQL acessível localmente ou por rede, com um banco para a aplicação
- EF Core CLI Tools (opcional, para gerar scripts de migrations):
  `dotnet tool install --global dotnet-ef`

### 1. Configurar a API

A API não sobe sem duas configurações, que não têm valor padrão versionado:

- `ConnectionStrings:DefaultConnection` — a string de conexão do PostgreSQL;
- `PlanejamentoSemanal:ChaveHmac` — segredo em Base64 de pelo menos 32 bytes,
  usado para assinar as propostas de planejamento semanal.

Em ambiente `Development`, a API carrega um arquivo `.env` local (ignorado
pelo Git) sem sobrescrever variáveis já definidas no processo. Um `.env` na
raiz do repositório, apenas com valores locais, tem esta forma:

```text
ConnectionStrings__DefaultConnection=<string-de-conexao-local>
PlanejamentoSemanal__ChaveHmac=<segredo-base64-de-pelo-menos-32-bytes>
```

Nunca versione senhas, strings de conexão ou a chave HMAC. O fuso horário já
tem padrão em `appsettings.json` (`America/Sao_Paulo`), e a descoberta de
concursos externos vem desabilitada; para ativá-la localmente, defina
`Integracoes__Concursos__Enabled=true` no ambiente do processo.

A API **não aplica migrations automaticamente** ao iniciar: o esquema do
banco precisa estar aplicado antes do uso. O procedimento completo de
configuração do ambiente, geração, revisão e aplicação controlada de
migrations está em [docs/ambiente-postgresql.md](docs/ambiente-postgresql.md),
e os detalhes de configuração da API estão no
[guia da API](src/CadernoAtlas.Api/README.md).

### 2. Iniciar a API

Na raiz do repositório:

```powershell
dotnet build .\CadernoAtlas.slnx
dotnet run --project .\src\CadernoAtlas.Api --launch-profile https
```

O perfil `https` responde em `https://localhost:7130` (e também em
`http://localhost:5233`) e é o perfil do desenvolvimento da Web: os cookies
de sessão e antiforgery são `Secure` e a API redireciona HTTP para HTTPS,
então o proxy do Vite aponta para a porta 7130. Sem `--launch-profile`, o
comando usa o perfil `http` (`http://localhost:5233`), que não fecha o login
pela Web. Se o certificado de desenvolvimento ainda não for confiável na
máquina, execute uma vez `dotnet dev-certs https --trust`.

Verificações rápidas, com a API em execução:

- `GET http://localhost:5233/health/live` — o processo está respondendo;
- `GET http://localhost:5233/health/ready` — a API consegue conectar ao banco;
- em `Development`, `GET http://localhost:5233/_dev/database-check` e a
  especificação OpenAPI em `http://localhost:5233/openapi/v1.json`.

### 3. Iniciar a Web

Com a API já em execução, em outro terminal:

```powershell
cd .\src\CadernoAtlas.Web
npm ci
npm run dev
```

Abra o endereço exibido pelo Vite no terminal. As chamadas da interface usam
caminhos relativos `/api/...`, e o servidor de desenvolvimento do Vite faz
proxy para `https://localhost:7130`; se a API não estiver iniciada no perfil
`https`, as telas
não conseguem carregar nem salvar dados. Detalhes de comandos, organização e
testes do frontend estão no [guia da Web](src/CadernoAtlas.Web/README.md).

## Testes

### API

```powershell
dotnet test .\CadernoAtlas.slnx
```

Os testes gerais usam SQLite em memória. A suíte também inclui uma categoria
específica que exige PostgreSQL real em um banco descartável dedicado cujo
nome termina em `_test`, configurado pela variável
`CADERNOATLAS_POSTGRES_TEST_CONNECTION_STRING`; sem essa configuração, essa
categoria não pode ser executada. Antes de rodá-la, leia
[docs/testes-postgresql.md](docs/testes-postgresql.md). O workflow de CI do
.NET provisiona esse banco e executa a solução completa.

### Web

Em `src/CadernoAtlas.Web`:

```powershell
npm run test:run
npm run lint
npm run typecheck
npm run build
```

O workflow de CI do frontend executa instalação limpa (`npm ci`), testes,
lint e build (que já inclui a verificação de tipos) em Node.js 24.x.

Este README não registra contagens nem resultados de testes: eles só devem
ser afirmados a partir de uma execução verificável.

## Documentação complementar

O [índice da documentação](docs/README.md) organiza todos os documentos e
indica a fonte oficial de cada assunto. Os principais são:

- [Guia da API](src/CadernoAtlas.Api/README.md) — configuração, execução,
  health checks e testes do backend.
- [Guia da Web](src/CadernoAtlas.Web/README.md) — tecnologias, organização,
  integração com a API, comandos, testes e CI do frontend.
- [Endpoints da API](docs/endpoints.md) — rotas, parâmetros, contratos,
  exemplos e códigos de retorno.
- [Roadmap da interface Web](docs/roadmap-interface-web.md) — estado
  confirmado, pendências e critérios de conclusão da Web.
- [Ambiente PostgreSQL](docs/ambiente-postgresql.md) e
  [testes PostgreSQL](docs/testes-postgresql.md) — conexões, migrations e a
  categoria de testes que depende do banco real.
- [Backup, restauração e retenção](docs/backup-restauracao.md) — rotina
  semanal, proteção do arquivo, ensaio de restauração e descarte.
- [Escopo do MVP](docs/escopo-mvp.md) — escopo original/expandido do MVP da
  API; é uma referência de escopo, não o inventário atual da plataforma.
- [AGENTS.md](AGENTS.md) — regras de trabalho para agentes de IA neste
  repositório.

## Estado atual e limites conhecidos

- A plataforma está em desenvolvimento. O estado detalhado e os critérios de
  conclusão da interface ficam no
  [roadmap da Web](docs/roadmap-interface-web.md), que é a fonte oficial
  desse acompanhamento.
- O login por cookie já é exigido pela API (sem cadastro público;
  nesta etapa, só a conta proprietária acessa). O isolamento de dados
  entre usuários está concluído e testado em todos os agregados
  (E3, com varredura final de fechamento), mas o segundo usuário
  continua bloqueado até decisão explícita de liberação; o rate
  limiting no login já está entregue
  (10 tentativas por IP a cada 5 minutos, `429` com `Retry-After`),
  assim como o da troca da própria senha (10 tentativas a cada
  5 minutos por usuário autenticado e IP, sem bloquear a conta)
  e a verificação fictícia de hash iguala o custo de login de
  e-mail inexistente ao de senha incorreta, contra enumeração
  temporal de contas; a Web completa o ciclo de autenticação na
  interface (E4): cliente HTTP com token antiforgery e `401` central,
  guarda de sessão na abertura, tela de login, logout e troca da
  própria senha na topbar (validando a senha atual, com a sessão
  renovada no sucesso), sem cadastro público nem recuperação de
  senha. A
  propriedade está fechada no banco: `UsuarioId` é obrigatório nas
  entidades raiz, preenchido na criação a partir do usuário
  autenticado, e as constraints de origem externa e de sobreposição
  de sessões são por usuário. Demandas, tarefas, sessões, planejamento e
  disponibilidades já são isolados por proprietário nas consultas (a proposta
  do planejamento é vinculada ao usuário pela assinatura; uma prévia emitida
  antes de uma atualização pode exigir nova prévia), e cadernos, seções e
  anotações também isolam por proprietário, e concursos, disciplinas e
  tópicos também. Com a varredura final (E3.6), o isolamento por
  proprietário está concluído; mesmo assim, nenhum segundo usuário é
  liberado sem decisão explícita, e o
  cadastro público segue desabilitado no servidor (`/register`
  responde `404`). A troca administrativa da senha da conta
  proprietária existe como comando de linha de comando
  (`--trocar-senha-proprietario=true`, validando a senha atual, com
  as senhas em variáveis de ambiente da sessão), e o
  provisionamento administrativo de um usuário autorizado também
  (`--provisionar-usuario=true`, com e-mail, senha temporária e nome
  opcional em variáveis da sessão, e-mail não confirmado e
  idempotência); os modos administrativos são mutuamente
  exclusivos. Nenhuma conta de segundo usuário foi criada por esse
  comando nesta etapa, e não há recuperação automática de senha: a
  troca pela própria pessoa exige conhecer a senha atual. A
  recuperação de quem esqueceu é administrativa, por linha de
  comando (`--redefinir-senha-usuario=true`, token gerado e
  consumido no mesmo processo, sem e-mail nem endpoint, senha
  temporária em variável da sessão trocada no primeiro acesso), e
  o acesso pode ser revogado e restaurado administrativamente
  (`--revogar-acesso-usuario=true` /
  `--restaurar-acesso-usuario=true`): revogar impede login novo na
  hora e derruba sessões na próxima revalidação do cookie
  (intervalo padrão de 30 minutos), sem excluir dados, e
  recuperar a senha de uma conta revogada não a reativa — só a
  restauração libera o acesso.
- A descoberta de concursos externos depende de um catálogo de terceiros e
  vem desabilitada por padrão; sem ativação, ela responde `503` de forma
  controlada, e o restante da plataforma continua funcionando.
- Recorrência de atividades, replanejamento automático e gamificação são
  direções futuras, não funcionalidades implementadas.

## Licença

Este projeto é distribuído sob a [licença MIT](LICENSE).
