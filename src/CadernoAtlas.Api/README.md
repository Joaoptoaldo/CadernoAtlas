# CadernoAtlas.Api

Backend do [CadernoAtlas](../../README.md): uma API REST em ASP.NET Core
(.NET 10) que concentra as regras de negócio da plataforma — demandas
acadêmicas, tarefas, disponibilidades, sessões de estudo, planejamento
semanal, concursos, disciplinas, tópicos do edital e cadernos de estudo — e
persiste os dados em PostgreSQL via Entity Framework Core.

Este guia cobre apenas a operação do componente: configuração, execução,
banco, health checks e testes. Os contratos HTTP completos (rotas,
parâmetros, exemplos e códigos de retorno) ficam em
[docs/endpoints.md](../../docs/endpoints.md), e os procedimentos de ambiente
PostgreSQL e migrations ficam em
[docs/ambiente-postgresql.md](../../docs/ambiente-postgresql.md).

## Tecnologias

- .NET 10, ASP.NET Core Web API com controllers
- Entity Framework Core 10 com provedor Npgsql (PostgreSQL)
- OpenAPI nativo do ASP.NET Core (exposto somente em `Development`)
- Problem Details (RFC 7807) para respostas de erro
- Health checks de liveness e readiness
- DotNetEnv para carregar o `.env` local em `Development`

As versões exatas das dependências estão em `CadernoAtlas.Api.csproj`.

## Organização interna

```text
CadernoAtlas.Api/
├── Contracts/            # DTOs de requisição e resposta, por área
│   ├── AnotacoesCaderno/
│   ├── Auth/
│   ├── Cadernos/
│   ├── Concursos/
│   ├── ConcursosExternos/
│   ├── DemandasAcademicas/
│   ├── DisciplinasEdital/
│   ├── DisponibilidadesEstudo/
│   ├── PlanejamentoSemanal/
│   ├── SecoesCaderno/
│   ├── SessoesEstudo/
│   ├── TarefasDemanda/
│   └── TopicosEdital/
├── Controllers/          # Endpoints HTTP, validação e coordenação
├── Extensions/           # Extensões (Guid do usuário, rate limiting de login e troca de senha)
├── Interfaces/           # Interfaces dos serviços de aplicação
├── Data/
│   ├── AppDbContext.cs   # Mapeamentos e restrições do EF Core
│   └── Migrations/       # Migrations versionadas do banco
├── Models/               # Entidades de domínio e enums
├── Services/             # Serviços de aplicação, regras e integrações
│   └── ConcursosExternos/  # Provedor do catálogo externo de concursos
├── Properties/
│   └── launchSettings.json  # Perfis http/https de desenvolvimento
├── Program.cs            # Host, serviços, configuração e pipeline HTTP
├── appsettings.json      # Configurações não sensíveis versionadas
└── appsettings.Development.json
```

Os controllers são focados em HTTP: validação de entrada, coordenação e
códigos de status. As regras determinísticas (priorização de demandas,
alocação do planejamento semanal, fingerprint dos dados e assinatura HMAC da
proposta) vivem em `Services/`, sem efeitos colaterais de I/O sempre que
possível.

O planejamento semanal e as sessões de estudo foram extraídos dos
controllers para serviços de aplicação (`PlanejamentoSemanalService` e
`SessaoEstudoService`, registrados como scoped e expostos pelas interfaces
`IPlanejamentoSemanalService` e `ISessaoEstudoService` em `Interfaces/`),
sem alteração dos contratos HTTP (PRs #50 e #51, integradas em
15/12/2026). Os dois serviços compartilham a classificação de erros do
PostgreSQL (`ErrosPostgreSql`, por SQLSTATE) e o mapeamento
`SessaoEstudoResponse.De` (PR #52). As demais áreas seguem nos controllers,
sem camada de serviço adicional.

## Áreas funcionais

Resumo das áreas atendidas; o contrato detalhado de cada rota está em
[docs/endpoints.md](../../docs/endpoints.md):

- **Demandas acadêmicas** (`/api/demandas-academicas`), incluindo a listagem
  priorizada com justificativas (`/api/demandas-academicas/priorizadas`).
  Não há exclusão física de demandas.
- **Tarefas de demanda**
  (`/api/demandas-academicas/{demandaId}/tarefas`), com ordenação automática
  e regras de ciclo de vida ligadas à situação da demanda.
- **Sessões de estudo** (`/api/sessoes-estudo`), com transições
  `iniciar`/`concluir`/`cancelar` e prevenção de sobreposição entre sessões
  ativas.
- **Disponibilidades de estudo** (`/api/disponibilidades-estudo`), apenas
  consulta e cadastro; não há edição nem exclusão.
- **Planejamento semanal** (`/api/planejamento-semanal/previa` e
  `/api/planejamento-semanal/confirmar`): prévia sem persistência e
  confirmação revalidada por fingerprint e assinatura HMAC.
- **Concursos** (`/api/concursos`), com proveniência de origem externa nas
  respostas; o cadastro manual retorna a lista de origens vazia e a edição a
  preserva.
- **Autenticação** (`AuthController`; `/api/auth/login`,
  `/api/auth/logout`, `/api/auth/me` e `/api/auth/csrf`), com cookie do
  Identity, antiforgery nas escritas e sem cadastro público.
- **Descoberta e importação de concursos externos**
  (`/api/concursos/descobertas` e
  `/api/concursos/descobertas/{identificadorExterno}/importar`): consulta a
  um catálogo de terceiros sem persistir nada e importação explícita de dados
  revisados. A importação cria somente o concurso e sua origem — não importa
  disciplinas nem tópicos. A integração é desabilitada por padrão (ver
  Configuração).
- **Disciplinas do edital** (`/api/concursos/{concursoId}/disciplinas`) e
  **tópicos/subtópicos**
  (`/api/concursos/{concursoId}/disciplinas/{disciplinaId}/topicos`), com
  status `Pendente`, `Estudando`, `Estudado` e `Revisar`.
- **Cadernos de estudo** (`/api/cadernos`), com CRUD completo e gestão na
  Web (consulta, cadastro, edição e exclusão com confirmação).
- **Seções e anotações dos cadernos**
  (`/api/cadernos/{cadernoId}/secoes` e
  `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes`), integrados à
  `main` pela PR #44: CRUD completo com
  integridade dos IDs da rota (combinação fora do contexto retorna
  `404`, incluindo exclusão concorrente durante a operação), exclusão
  em cascata caderno → seções → anotações, `quantidadeAnotacoes`
  calculada pela API e listagem de anotações resumida, sem o Markdown.
  Título de seção/anotação tem de 2 a 150 caracteres após aparar
  espaços e o conteúdo Markdown, de 1 a 50.000 caracteres preservados
  como enviados; os limites contam caracteres Unicode (code points) e
  o caractere nulo é inválido (`400`). A migration
  `20261213213535_AdicionarSecoesEAnotacoesCaderno` foi aplicada no
  banco de desenvolvimento. A Web expõe o workspace de conteúdo com
  gestão de seções e de anotações, com editor visual (Tiptap) como modo padrão, edição direta em
  Markdown como alternativa e leitura formatada; imagens em
  Markdown são preservadas na edição visual (imagem dentro de
  link perde o link, com aviso no formulário), e nota de rodapé,
  entidade HTML nomeada e subscrito com `~` único só no modo
  Markdown, com aviso no formulário. Contratos completos
  na seção 8 de
  [docs/endpoints.md](../../docs/endpoints.md).

Convenções gerais do contrato: requisições e respostas em JSON, datas
`DateOnly` em `yyyy-MM-dd`, carimbos temporais em ISO 8601 UTC e erros em
Problem Details. Os enums são serializados como números no JSON, com exceção
do status do tópico do edital, que trafega como texto. Os detalhes e as
exceções ficam em [docs/endpoints.md](../../docs/endpoints.md).

## Configuração

A API lê a configuração padrão do ASP.NET Core (`appsettings.json`,
`appsettings.{Ambiente}.json`, variáveis de ambiente e demais provedores).
Em `Development`, `Program.cs` também carrega um arquivo `.env` local com
DotNetEnv (`NoClobber().TraversePath()`): ele procura o arquivo no caminho da
aplicação e nos diretórios ascendentes, sem sobrescrever variáveis já
definidas no processo. Fora de `Development`, o `.env` não é carregado, e as
configurações precisam vir do ambiente de execução.

Nas variáveis de ambiente, os dois-pontos das chaves viram dois sublinhados:
`ConnectionStrings:DefaultConnection` é definida como
`ConnectionStrings__DefaultConnection`.

### Chaves obrigatórias

Sem estas chaves, a aplicação não inicia:

| Chave | Padrão versionado | Comportamento se ausente ou inválida |
|---|---|---|
| `ConnectionStrings:DefaultConnection` | Nenhum | Ausente ou vazia, a inicialização falha com erro de configuração. É a string de conexão do PostgreSQL usada pelo `AppDbContext`. |
| `PlanejamentoSemanal:ChaveHmac` | Nenhum | Ausente ou vazia, a inicialização falha. O valor precisa ser Base64 válido que decodifique para pelo menos 32 bytes; caso contrário, a inicialização também falha. |
| `FusoHorario` | `America/Sao_Paulo` em `appsettings.json` | Obrigatória no código, mas já satisfeita pelo padrão versionado. Identificador inválido faz a inicialização falhar; use um identificador IANA válido. |

A chave HMAC é um segredo: gere um valor aleatório de pelo menos 32 bytes,
codifique em Base64 e guarde-o fora do repositório (no `.env` local ou nas
variáveis do ambiente). Trocar a chave invalida propostas de planejamento
geradas antes da troca, porque a assinatura deixa de conferir.

Exemplo de `.env` local, somente com placeholders:

```text
ConnectionStrings__DefaultConnection=<string-de-conexao-local>
PlanejamentoSemanal__ChaveHmac=<segredo-base64-de-pelo-menos-32-bytes>
```

O `.env` é ignorado pelo Git e nunca deve ser versionado. Não registre
senhas, strings de conexão completas nem a chave HMAC em código, exemplos
versionados, logs ou documentação.

### Integração de concursos externos

A seção `Integracoes:Concursos` controla o catálogo externo de concursos.
Os padrões versionados em `appsettings.json` são:

| Chave | Padrão | Observações |
|---|---|---|
| `Integracoes:Concursos:Enabled` | `false` | Com `false`, a API sobe normalmente, mas descoberta e importação respondem `503`. Para ativar localmente: `Integracoes__Concursos__Enabled=true`. |
| `Integracoes:Concursos:BaseAddress` | `https://www.vagalix.com.br/` | Precisa ser URL absoluta HTTP/HTTPS; valor inválido derruba a inicialização, mesmo com a integração desabilitada. |
| `Integracoes:Concursos:TimeoutSeconds` | `20` | Precisa estar entre 1 e 120; fora dessa faixa, a inicialização falha. |

Com a integração ativada, falhas de rede, timeout ou catálogo inválido nos
endpoints de descoberta e importação são respondidas com `503`, sem afetar o
restante da API. A consulta ao catálogo é feita a cada requisição, sem cache
no provedor.

### Outras observações

- `Logging` e `AllowedHosts` seguem os padrões do template em
  `appsettings.json`; `appsettings.Development.json` só ajusta o logging.
- A seção `Database` presente em `appsettings.json` (host, porta, nome e
  usuário) **não é lida** pela API: a conexão efetiva é somente
  `ConnectionStrings:DefaultConnection`. Não a trate como configuração
  operacional.
- O projeto declara um `UserSecretsId`, mas o fluxo local documentado neste
  repositório é o `.env` em `Development` e variáveis de ambiente nos demais
  casos.

## Banco de dados e migrations

O acesso a dados usa Entity Framework Core com o provedor Npgsql. As
migrations ficam em `Data/Migrations/` e fazem parte do repositório.

Pontos operacionais importantes:

- A API **não aplica migrations automaticamente** ao iniciar. O esquema do
  banco alvo precisa estar aplicado antes do uso; caso contrário, os
  endpoints que acessam o banco falham.
- Parte das garantias de integridade vive no PostgreSQL, como a restrição de
  exclusão que impede a sobreposição de sessões `Planejada` e `EmAndamento`.
  Um banco criado por outro caminho, sem as migrations, pode não ter essas
  restrições.
- A conexão da API, a conexão direta usada para aplicar scripts SQL e a
  conexão dos testes PostgreSQL são três coisas distintas e não devem ser
  misturadas.

O procedimento completo — configurar o ambiente, gerar o script SQL sem
executá-lo, revisar e aplicar de forma controlada — está em
[docs/ambiente-postgresql.md](../../docs/ambiente-postgresql.md). Não duplique
esse procedimento aqui; ele é a fonte oficial do tema.

## Como executar

Pré-requisitos: .NET 10 SDK e PostgreSQL acessível, com as configurações
obrigatórias definidas e o esquema aplicado.

Na raiz do repositório:

```powershell
dotnet build .\CadernoAtlas.slnx
dotnet run --project .\src\CadernoAtlas.Api
```

Os perfis de `Properties/launchSettings.json` são:

| Perfil | URL | Ambiente |
|---|---|---|
| `http` (padrão do `dotnet run`) | `http://localhost:5233` | `Development` |
| `https` | `https://localhost:7130` e `http://localhost:5233` | `Development` |

Para usar o perfil HTTPS:

```powershell
dotnet run --project .\src\CadernoAtlas.Api --launch-profile https
```

O desenvolvimento da Web usa o perfil `https`: o proxy do Vite aponta para
`https://localhost:7130`, porque os cookies de sessão e antiforgery são
`Secure`. Fora do ambiente `Testing`, a API redireciona HTTP para HTTPS
quando um endereço HTTPS está configurado; pelo perfil `http`, o login pela
Web não fecha. Se o certificado de desenvolvimento ainda não for confiável
na máquina, execute uma vez `dotnet dev-certs https --trust`.

## Health checks e diagnóstico

| Rota | Ambientes | Significado |
|---|---|---|
| `GET /health/live` | Todos | Liveness: o processo está respondendo, sem depender de serviços externos. |
| `GET /health/ready` | Todos | Readiness: verifica se a API consegue conectar ao banco configurado. |
| `GET /_dev/database-check` | Somente `Development` | Diagnóstico local de conexão: `200` com `{"status":"ok","database":"connected"}` ou `503` quando o banco está indisponível. |
| `GET /openapi/v1.json` | Somente `Development` | Especificação OpenAPI gerada a partir dos controllers. |

As respostas de `/health/live` e `/health/ready` são mínimas, no formato
`{"status":"Healthy"}` ou `{"status":"Unhealthy"}`, com o código HTTP
correspondente. Se a aplicação nem iniciar, o problema é de configuração
(ver Configuração), não de health check.

Observação: o projeto ainda expõe `GET /WeatherForecast`, resíduo do template
inicial do ASP.NET Core, mantido por decisão registrada e protegido pela
autenticação como os demais endpoints. Ele não é uma funcionalidade do
produto e não deve ser usado por clientes.

## Testes

Os testes da API ficam em `tests/CadernoAtlas.Api.Tests` e fazem parte da
solução. Na raiz do repositório:

```powershell
dotnet test .\CadernoAtlas.slnx
```

Como a suíte é organizada:

- **Testes gerais** usam `CustomWebApplicationFactory`, que sobe a API em
  ambiente `Testing` substituindo o PostgreSQL por SQLite em memória. Eles
  cobrem controllers, validações e regras de negócio, mas não exercitam as
  migrations nem as restrições específicas do PostgreSQL. Os clientes
  autenticados usam o fluxo real de login e CSRF (`POST /api/auth/login` e
  `GET /api/auth/csrf`), por meio do `AutenticacaoTesteHandler` interno e
  compartilhado; os testes de acesso anônimo usam cliente sem autenticação.
  Para os testes de acesso cruzado do isolamento por proprietário (E3), a
  factory oferece um segundo usuário opt-in e logável
  (`CriarSegundoUsuarioAsync`/`CriarClienteSegundoUsuarioAsync`, idempotente),
  criado só quando o teste pede; todos os agregados têm testes de acesso
  cruzado e o fechamento do E3 tem arquivo próprio
  (`IsolamentoFechamentoTests.cs`: matriz anônima, `/register` em 404,
  propriedade imutável por PUT e criação pelas claims), e o cadastro
  público segue desabilitado.
- **Categoria PostgreSQL** (`Category=PostgreSql`) roda contra um banco
  PostgreSQL real e descartável, cujo nome precisa terminar em `_test`
  (banco dedicado `cadernoatlas_test`), configurado pela variável
  `CADERNOATLAS_POSTGRES_TEST_CONNECTION_STRING`. A fixture aplica as
  migrations nesse banco. A factory cria a conta de teste via
  `UserManager<Usuario>` se ela ainda não existir e autentica seus clientes
  pelo mesmo handler real de login e CSRF; o segundo usuário opt-in também
  está disponível nela (`CriarClienteSegundoUsuario`), como conta fixa do
  banco compartilhado. Nunca aponte essa variável para o
  banco de desenvolvimento.

Para executar somente a categoria PostgreSQL, depois de configurar a
variável no processo atual:

```powershell
dotnet test .\CadernoAtlas.slnx --filter "Category=PostgreSql"
```

Pré-requisitos, comportamento da fixture e cenários cobertos estão em
[docs/testes-postgresql.md](../../docs/testes-postgresql.md). Como a execução
completa da solução inclui essa categoria, ela exige a variável configurada;
o workflow de CI (`.github/workflows/dotnet.yml`) provisiona PostgreSQL 16
com o banco `cadernoatlas_test`, define as variáveis necessárias e executa
restore, build em `Release` e testes em push, em pull requests para a `main`
e manualmente.

Este guia não afirma contagens nem resultados de testes: eles só devem ser
registrados a partir de uma execução verificável.

## Limites atuais

- A API exige login por cookie do ASP.NET Core Identity
  (`Usuario : IdentityUser<Guid>`, `IdentityUserContext` sem papéis,
  unicidade de e-mail também no banco): `POST /api/auth/login`,
  `POST /api/auth/trocar-senha`, `POST /api/auth/logout`,
  `GET /api/auth/me` e `GET /api/auth/csrf`,
  com antiforgery nas operações de escrita e política fallback
  autenticada (exceções: login e health checks). Não há cadastro
  público (`/register` responde 404) nem recuperação automática de
  senha nesta etapa; o isolamento de dados entre usuários está
  concluído e testado em todos os agregados (E3, com varredura final
  de fechamento) e o login tem rate limiting por IP (10 tentativas
  a cada 5 minutos, janela deslizante, `429` ProblemDetails com
  `Retry-After`; contadores em memória por instância e cota
  compartilhada atrás do mesmo NAT são limitações conhecidas), a
  troca da própria senha tem rate limiting próprio por usuário
  autenticado e IP (10 tentativas a cada 5 minutos, janela
  deslizante, `429` ProblemDetails com `Retry-After`, sem alimentar
  o lockout do Identity nem bloquear a conta) e
  verificação fictícia de hash nos caminhos sem verificação real
  (e-mail inexistente, conta já bloqueada, conta sem hash e conta
  não permitida), com exatamente uma verificação de senha por
  tentativa, contra enumeração temporal de contas — sem prometer
  tempo de resposta idêntico, pois banco e rede continuam
  variando, e hashes legados com parâmetros antigos podem custar
  diferente do fictício vigente, mas
  o segundo usuário ainda não foi liberado e segue pendente de
  decisão explícita e da preparação operacional, e a conta
  proprietária é provisionada administrativamente com
  `--provisionar-proprietario=true`, com e-mail e senha em variáveis
  de ambiente da sessão (`CADERNOATLAS_PROPRIETARIO_EMAIL`/`_SENHA`,
  nome opcional em `_NOME`), e a senha dela pode ser trocada pelo
  modo administrativo `--trocar-senha-proprietario=true` (mutuamente
  exclusivo com os provisionamentos), validando a senha atual e
  lendo e-mail, senha atual e senha nova de variáveis da sessão
  (`_EMAIL`, `_SENHA_ATUAL`, `_SENHA_NOVA`), nunca de argumentos ou
  logs. Um usuário autorizado pode ser provisionado pelo modo
  administrativo `--provisionar-usuario=true`, com e-mail, senha
  temporária e nome opcional em variáveis da sessão
  (`CADERNOATLAS_USUARIO_EMAIL`/`_SENHA_TEMPORARIA`/`_NOME`), nunca
  em argumentos ou logs; é idempotente (conta existente não é
  alterada), o e-mail nasce não confirmado, pois o provisionamento
  não prova posse do endereço, e a senha temporária deve ser
  trocada pela pessoa no primeiro acesso, como etapa do
  procedimento de liberação, pela rota autenticada
  `POST /api/auth/trocar-senha` (usuário das claims, token
  antiforgery, validação da senha atual e da política da nova,
  sessão renovada no sucesso; sem recuperação para quem não conhece
  a atual). Nenhuma conta de segundo usuário foi
  criada nesta etapa. Quem esqueceu a senha é recuperado
  administrativamente pelo modo `--redefinir-senha-usuario=true`
  (e-mail e senha temporária nova em variáveis da sessão
  `CADERNOATLAS_USUARIO_EMAIL`/`_SENHA_TEMPORARIA_NOVA`; token de
  redefinição gerado e consumido no mesmo processo, só no ramo
  administrativo, sem e-mail nem endpoint; vale também para a
  conta proprietária; limpa o bloqueio temporário e o contador de
  tentativas, mas preserva uma revogação administrativa). O
  acesso pode ser revogado e restaurado pelos modos
  `--revogar-acesso-usuario=true` e
  `--restaurar-acesso-usuario=true` (e-mail em
  `CADERNOATLAS_USUARIO_EMAIL`): a revogação é um valor reservado
  de `LockoutEnd` (9999-01-01), distinto do bloqueio temporário
  por tentativas, impede login novo na hora e atualiza o security
  stamp — uma sessão já aberta pode sobreviver até a próxima
  revalidação do cookie (intervalo padrão de 30 minutos); nenhum
  dado é excluído, restaurar não redefine a senha e recuperar a
  senha de conta revogada não a reativa. Os seis modos
  administrativos são mutuamente exclusivos. A troca atualiza o security stamp; cookies emitidos antes
  podem sobreviver até a próxima revalidação (intervalo padrão de
  30 minutos), e apagar a cópia local do cookie não revoga cópias
  existentes em outros lugares. As entidades raiz têm `UsuarioId`
  obrigatório (`NOT NULL`) com FK para `AspNetUsers`, preenchido na
  criação a partir da identidade autenticada
  (`Extensions/ClaimsPrincipalExtensions.cs`), nunca pelo corpo da
  requisição; a origem externa referencia o concurso por FK composta
  `(ConcursoId, UsuarioId)`, sua unicidade é por usuário e a
  não sobreposição de sessões ativas também. As consultas de demandas,
  tarefas e sessões já isolam por proprietário (registro de outro dono
  responde 404 como inexistente, e vínculo de outro dono responde o
  mesmo 400 de inexistente); o planejamento semanal e a listagem de
  disponibilidades também só enxergam dados do usuário autenticado, e a
  proposta do planejamento é vinculada ao usuário pela assinatura HMAC
  (proposta de outro usuário responde o mesmo 409 de proposta
  desatualizada; prévia emitida antes de uma atualização pode exigir nova
  prévia). Cadernos, seções e anotações também isolam por proprietário
  (registro de outro dono responde 404 como inexistente nos três níveis);
  concursos, disciplinas e tópicos também isolam por proprietário nos três
  níveis (pai de outro dono responde o mesmo 400 genérico de pai inválido).
  Com a varredura final (E3.6), o isolamento por proprietário está
  concluído e o login é limitado por IP; mesmo assim, nenhum
  segundo usuário foi liberado: a liberação segue pendente de decisão
  explícita e da preparação operacional, o cadastro público segue
  desabilitado no servidor e a integração de autenticação/CSRF na
  Web (E4) está concluída, com tela de login, logout e troca da
  própria senha. A separação
  acontece na API, pela identidade autenticada; não há interface de
  gestão de usuários. Forwarded headers são desligados por
  padrão (`Proxy:ForwardedHeadersEnabled`); atrás de proxy reverso,
  o ambiente declara os proxies/redes confiáveis
  (`Proxy:KnownProxies`/`KnownNetworks`) — ligado sem declaração, a
  API não sobe, e `X-Forwarded-For` de origem não confiável é
  ignorado.
- A descoberta de concursos externos depende de catálogo de terceiros e vem
  desabilitada por padrão.
- Disponibilidades de estudo não têm edição nem exclusão; demandas não têm
  exclusão física.
- Cadernos de estudo têm gestão na Web (consulta, cadastro, edição e
  exclusão) e workspace de conteúdo com gestão de seções e de
  anotações em Markdown (editor visual como modo padrão, edição direta em Markdown
  como alternativa e leitura formatada, com as limitações de
  conversão registradas no README da Web). O conteúdo interno está
  integrado à `main` (PRs #44, #45 e #46), com a migration aplicada no
  desenvolvimento, validação integrada aprovada em 14/12/2026 contra o
  banco descartável de testes e sem vínculo com concursos, disciplinas
  ou tópicos.

## Referências

- [README principal](../../README.md) — visão geral da plataforma e execução
  integrada.
- [Guia da Web](../CadernoAtlas.Web/README.md) — frontend que consome esta
  API.
- [Endpoints da API](../../docs/endpoints.md) — contratos HTTP completos.
- [Ambiente PostgreSQL](../../docs/ambiente-postgresql.md) — conexões,
  migrations e aplicação controlada de scripts.
- [Backup, restauração e retenção](../../docs/backup-restauracao.md) —
  rotina semanal, proteção do arquivo, ensaio de restauração e descarte.
- [Testes PostgreSQL](../../docs/testes-postgresql.md) — categoria de testes
  com banco real.
- [Índice da documentação](../../docs/README.md) — fonte oficial de cada
  assunto.
