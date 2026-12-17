# Roadmap atual da interface Web — CadernoAtlas

Este documento orienta a conclusão funcional da interface Web existente.
Ele descreve o estado confirmado no código e nos testes, as dependências entre
as próximas etapas e os critérios para considerar o frontend concluído.

Os contratos HTTP, DTOs, enums, validações e códigos de erro permanecem
documentados em [endpoints.md](endpoints.md). As decisões do algoritmo de
planejamento semanal permanecem em
[adr/001-planejamento-semanal-mvp.md](adr/001-planejamento-semanal-mvp.md).
O escopo do MVP original da API está em [escopo-mvp.md](escopo-mvp.md), e o
índice e as responsabilidades documentais estão em [README.md](README.md).

## 1. Princípios e limites

O fluxo principal da Web deve ajudar o estudante a construir uma semana
possível, sem recalcular prioridades ou alocações no navegador e sem salvar
uma prévia automaticamente. O servidor continua sendo a fonte de verdade do
planejamento.

Este roadmap não altera a API, o banco, as regras de domínio ou o escopo
original do MVP. A interface deve usar os contratos disponíveis e não criar
campos, endpoints ou regras paralelas apenas para atender a uma tela.

A decisão de hospedagem, publicação, domínio, configuração de produção e
demais detalhes operacionais fica deliberadamente adiada até que as
funcionalidades relevantes da API estejam disponíveis pela interface e os
fluxos tenham sido testados e validados. A futura análise de alternativas
também deverá considerar a restrição de custo inicial.

## 2. Estado atual confirmado

### 2.1 Stack e localização

- Frontend em React, TypeScript e Vite, em
  [`src/CadernoAtlas.Web/`](../src/CadernoAtlas.Web/).
- Testes de interface com Vitest, Testing Library e `jsdom`, em
  [`tests/CadernoAtlas.Web.Tests/`](../tests/CadernoAtlas.Web.Tests/).
- Scripts disponíveis em
  [`package.json`](../src/CadernoAtlas.Web/package.json): `dev`, `start`,
  `build`, `lint`, `preview`, `test`, `test:run` e `typecheck`.
- CI do frontend em
  [`node.js.yml`](../.github/workflows/node.js.yml), com instalação via
  `npm ci`, testes, lint e build em Node.js 24.

React + Vite não são uma escolha pendente deste roadmap: são a stack adotada
no estado atual. Uma troca futura exigiria uma decisão específica e não faz
parte destas fases.

### 2.2 Funcionalidades utilizáveis

**Implementada — planejamento semanal:** a tela inicial carrega demandas
priorizadas e disponibilidades, permite trocar a semana, gerar uma prévia,
exibir alocações e atividades não alocadas, e confirmar a proposta. A
confirmação preserva `inicioSemana`, `agora`, `propostaId` e `alocacoes`
retornados pela API; não recalcula esses valores no navegador.

**Implementada — estados do fluxo principal:** há estados de carregamento,
erro localizado, lista vazia, prévia sem alocações, confirmação, conflito
`409`, erro `400`, erro `5xx` e falha de rede. Prévia e confirmação também
impedem envios duplicados durante a operação.

**Implementada — consulta e criação de disponibilidade:** a interface
consulta os intervalos da semana, calcula o total por meio dos horários
recebidos e oferece cadastro de novo intervalo dentro da semana exibida.

**Implementada — consulta, filtros, criação e edição de demandas:** a
interface consulta demandas priorizadas para o planejamento, consulta a lista
completa, filtra por situação, tipo, importância e prazo, cria novas demandas
e atualiza uma demanda existente. Após mutações, invalida a prévia e recarrega
os dados afetados.

**Implementada — gestão de tarefas de demandas:** o cartão de demanda expande
uma lista carregada sob demanda; a interface consulta, cria e edita tarefas
(título, descrição, esforço, situação e ordem). Operações concorrentes
incompatíveis são bloqueadas. A prévia é invalidada após atualizações
confirmadas ou quando o resultado de uma mutação pode ser incerto. Exclusão (`DELETE`) está disponível para demandas ativas, com confirmação explícita e recarga da lista após sucesso. Erros de resultado incerto exigem consulta da lista antes de tentar novamente. Sessões vinculadas continuam existindo, mas perdem o vínculo com a tarefa excluída.

**Implementada — gestão de sessões de estudo:** a interface lista sessões com filtros por situação e período, consulta detalhes, cria e edita sessões planejadas, inicia, conclui e cancela respeitando as situações permitidas pela API, e exclui somente sessões planejadas. Concorrência entre mutações é bloqueada; resultados incertos (falha de rede, timeout, 5xx) registram incerteza persistente e exigem reconciliação via consulta individual (GET) antes de nova tentativa; exclusão confirmada com falha na atualização da lista gera `MutationSyncError` sem repetir o DELETE.

**Implementada e integrada à `main` — descoberta externa de concursos:** a
navegação inclui consulta ao catálogo externo com filtros, paginação e
apresentação dos metadados e da proveniência. O usuário pode revisar os dados
pré-preenchidos e confirmar explicitamente a importação; a interface também
identifica concursos já importados. Não há cadastro automático. Resultados
incertos exigem reconciliação antes de uma nova tentativa; HTTP 503 é tratado
como erro conhecido e permite nova tentativa manual sem reconciliação. A
integração da descoberta externa foi concluída pelas PRs #28 e #29.

**Implementada e integrada à `main` — gestão interna de concursos:** a navegação
inclui a seção "Meus concursos", permitindo consultar e pesquisar concursos
cadastrados por nome, órgão ou banca, visualizar seus dados cadastrais e
referências de proveniência, cadastrar novos registros e editar concursos
existentes. A edição envia somente os campos cadastrais, preservando as
referências externas retornadas pela API. Em operações com resultado incerto,
o usuário pode tentar reconciliar o resultado ou encerrar explicitamente o
acompanhamento local. O encerramento não cancela nem desfaz a operação no
servidor; a interface alerta que a mutação pode ter sido aplicada e que uma
nova tentativa pode gerar duplicidade ou sobrescrever dados. A integração
foi concluída pela PR #30, mesclada em 2026-12-11. A exclusão de
concursos foi implementada a partir dos detalhes, com confirmação que
explica os efeitos em cascata (disciplinas, tópicos, subtópicos e
metadados de proveniência locais; o registro do catálogo externo não é
excluído), resultado incerto acompanhado em memória sem repetição
automática, reconciliação por consulta individual e decisões explícitas
de manter ou excluir novamente precedidas de nova consulta; falha de
atualização da lista após exclusão confirmada gera `MutationSyncError`,
sem novo DELETE. A validação contra a API real segue pendente (Fase 4).

**Implementada e integrada à `main` — tópicos e subtópicos do edital:**
dentro de cada disciplina, a sub-visão de tópicos exibe a árvore
hierárquica derivada da lista plana da API, com cadastro, edição com
mudança de hierarquia, exclusão em cascata com confirmação e status de
estudo. Resultados incertos são acompanhados individualmente por tópico:
exclusões protegem somente a região que a cascata pode alcançar e podem
ter o acompanhamento encerrado explicitamente após consulta que confirma
a existência do tópico, mediante aviso de risco; edições podem ser
resolvidas usando os dados atuais do servidor ou reaplicando os valores
originais, sempre com nova consulta antes da decisão e revalidação da
hierarquia na reaplicação. A integração foi concluída pela PR #35.

**Parcial — qualidade de interface:** o código possui navegação entre
planejamento, demandas, sessões e descoberta de concursos, link para pular ao
conteúdo principal, estados semânticos de status/alerta e formulários com
validações básicas. Ainda falta validar completamente teclado, foco,
responsividade e comportamento em um navegador real.

### 2.3 Testes e limitações atuais

Os testes de interface estão organizados em
[`tests/CadernoAtlas.Web.Tests/`](../tests/CadernoAtlas.Web.Tests/) com a seguinte estrutura:
- `demands/` — `demands.test.jsx`
- `demand-tasks/` — `demandTasks.test.jsx`
- `availability/` — `availability.test.jsx`
- `planning/` — `planning.test.jsx`
- `study-sessions/` — `StudySessions.list.test.jsx`, `StudySessions.create.test.jsx`, `StudySessions.transitions.test.jsx`, `StudySessions.delete.test.jsx`, `helpers.jsx`
- `contest-discovery/` — `contestDiscoveryUi.test.jsx`
- `contest-management/` — `contestManagementUi.test.jsx`, `contestManagementHooks.test.jsx`
- `contest-disciplines/` — `contestDisciplinesPanel.test.jsx`, `contestDisciplinesIntegration.test.jsx`, `contestDisciplinesTestHelpers.jsx`, `contestTestHarness.jsx`
- `contest-topics/` — `contestTopicsPanel.test.jsx`, `contestTopicsIntegration.test.jsx`, `contestTopicTree.test.jsx`, `contestTopicsTestHelpers.jsx`
- `cadernos/` — `cadernosPanel.test.jsx`, `cadernosIntegration.test.jsx`
- `hooks/` — `contestDiscoveryHooks.test.jsx`, `useDemandMutations.test.jsx`, `useStudySessions.test.jsx`, `useStudySessionsData.test.jsx`, `useContestDisciplines.test.jsx`, `useContestDisciplineMutations.test.jsx`, `useContestDisciplineUncertain.test.jsx`, `useContestTopics.test.jsx`, `useContestTopicMutations.test.jsx`, `useContestTopicUncertainDeletions.test.jsx`, `useCadernoMutations.test.jsx`
- Infraestrutura compartilhada em [`helpers/`](../tests/CadernoAtlas.Web.Tests/helpers/)
  (`fetchMocks.js`, `mountApp.js`, `renderApp.jsx` e `ui.js`)

Em 12/12/2026, a suíte foi simplificada sem alterar código de produção:
44 arquivos e 739 testes (844.057 bytes com helpers) passaram a 28 arquivos e
285 testes (321.384 bytes, redução de 61,9%). A redução veio de consolidar a
mesma regra testada em hook, painel e integração em uma única camada, fundir
cenários sequenciais de resultado incerto, parametrizar casos equivalentes e
remover verificações de apresentação repetidas e opções mortas do mock de API.
Foram preservadas as garantias de operações incertas sem repetir
POST/PUT/DELETE, `MutationSyncError`, concorrência, persistência e
reconciliação, cascatas e regiões protegidas de tópicos, liberação explícita de
exclusões incertas, transições de sessões, prévia do planejamento e proveniência
da importação de concursos. A árvore de tópicos, lógica pura, roda em ambiente
`node`; os demais arquivos seguem em `jsdom`, sem paralelismo entre arquivos.
Novos testes devem seguir a mesma separação: lógica pura sem DOM, regra de
mutação/reconciliação no hook, fluxo do usuário no componente e integração
apenas quando a interação entre camadas for a garantia.

Em 13/12/2026, uma segunda simplificação reduziu a suíte de 28 arquivos e
296 testes (353.655 bytes com helpers) para 26 arquivos e 168 testes
(226.633 bytes, redução de 35,9%), também sem alterar código de produção.
A redução veio de consolidar preparação e fixtures em harnesses locais,
fundir cenários sequenciais, parametrizar casos equivalentes e remover
opções mortas do mock de API, preservando as mesmas garantias — incluindo
persistência indisponível de disciplinas e tópicos com proteção em memória,
decisões de edição incerta de tópicos e liberação explícita de exclusões.
A meta de 43% a 50% não foi atingida: uma revisão crítica independente
repôs garantias que a primeira passada havia removido, e forçar o percentual
exigiria cortá-las. Na mesma alteração, o Vitest passou a usar
`pool: 'vmThreads'`, reutilizando o ambiente `jsdom` por worker com contexto
novo por arquivo e mantendo `fileParallelism: false`; como o ambiente é
reutilizado, os testes precisam continuar limpando `sessionStorage`, mocks e
listeners explicitamente, sem depender de isolamento entre arquivos.

Em 13/12/2026, uma terceira simplificação reduziu a suíte de 30 arquivos e
221 testes (282.383 bytes com helpers) para 30 arquivos e 163 testes
(197.996 bytes, redução de 29,9%), sem alterar código de produção. A
redução veio de consolidar a mesma garantia testada em hook, painel e
integração em uma única camada, remover variantes menores de cenários já
cobertos em outra entidade ou camada e compactar helpers e fixtures,
preservando operações incertas sem repetir POST/PUT/DELETE, reconciliação e
decisões com nova consulta, `MutationSyncError`, persistência e
indisponibilidade do `sessionStorage`, liberação explícita, regiões
protegidas e cascatas de tópicos, concorrência, payloads, caminhos
400/404/409, proveniência da importação, foco do detalhe de sessão e o CRUD
essencial de cada seção.

Os testes cobrem os fluxos de disponibilidade, demandas, tarefas, planejamento,
sessões de estudo (listagem, filtros, criação, edição, transições de situação,
exclusão de planejadas, concorrência, resultados incertos e reconciliação via
GET individual) e descoberta de concursos (consulta, filtros, paginação,
revisão humana, confirmação explícita, identificação de concursos importados,
tratamento de falhas conhecidas/incertas e reconciliação). Os testes da
importação cobrem que HTTP 503 resulte em erro conhecido, sem GET automático,
e permita nova tentativa manual; resultados incertos permanecem bloqueados até
reconciliação. A gestão interna cobre consulta, pesquisa, cadastro, edição,
proveniência, validação, concorrência, reconciliação e encerramento explícito do
acompanhamento em resultados incertos. Também verifica o bloqueio de novas
mutações enquanto a lista está carregando ou após erro de atualização. São
evidências de comportamento da implementação, não uma afirmação de que todos os
critérios deste roadmap já foram atendidos.

Em 08/11/2026, o **Frontend CI** passou com 17 arquivos e 186 testes, lint e build. O **Backend CI** passou com 221 testes, incluindo validação com PostgreSQL.

O workflow do frontend já executa testes, lint e build. Ainda permanecem:

- validação dos fluxos contra a API real, em ambiente seguro;
- revisão em navegador real de responsividade, teclado, foco e acessibilidade;
- cobertura de lacunas contratuais e de estados que não estão comprovados nos
  testes atuais;
- implementação ou decisão registrada para os grupos de funcionalidades
  destinados ao usuário final que ainda não aparecem na Web.

## 3. Inventário da API e estado correspondente na Web

As classificações abaixo se referem à interface atual, não à existência dos
endpoints. Os contratos detalhados devem ser consultados em
[endpoints.md](endpoints.md).

| Grupo da API | Estado na Web | Trabalho restante | Critério de aceitação | Dependências |
|---|---|---|---|---|
| Demandas acadêmicas: listar priorizadas, listar com filtros, criar e atualizar | **Implementada** para os fluxos atualmente expostos | Confirmar contra a API real e fechar as lacunas de erro, acessibilidade e validação visual | Usuário consulta, filtra, cria e edita uma demanda sem perder o contexto; respostas e erros do contrato são apresentados corretamente | API de demandas; fluxo de planejamento para invalidar prévias |
| Tarefas vinculadas a demandas | **Implementada** | Validar ponta a ponta contra API real; confirmar consistência da ordenação após exclusão e efeitos sobre vínculo das sessões | Consulta, criação, edição e exclusão de tarefas são utilizáveis; erros de resultado incerto exigem reconciliação antes de reenvio; sessões vinculadas continuam existindo mas perdem o vínculo com a tarefa excluída | Demanda selecionada; contratos de tarefas; regras de conclusão da demanda; vínculo com sessões |
| Disponibilidades de estudo: listar e criar | **Implementada** para a fatia semanal | Validar conflitos e recuperação contra a API real; decidir se edição/exclusão serão necessárias quando a API não as oferece | Usuário consulta e cria intervalos na semana, entende vazio, erro e conflito `409`, sem intervalo fora da semana | API de disponibilidades; seletor de semana |
| Sessões de estudo: listar, criar, editar, iniciar, concluir, cancelar e excluir | **Implementada** para as operações atualmente disponíveis: listagem com filtros, consulta de detalhes, criação/edição de planejadas, iniciar/concluir/cancelar respeitando estados, exclusão apenas de planejadas; concorrência bloqueada, incerteza persistente e reconciliação via GET individual; validação integrada ponta a ponta ainda pendente | Validar contra a API real o ciclo completo de estados, reconciliação de exclusão e bloqueio de concorrência; confirmar consistência de situações e ações habilitadas | Usuário consulta, filtra, cria, edita e altera situação de sessões; exclusão permitida somente quando `situacao === 0`; `400`, `404`, `409`, `5xx`, rede e concorrência tratados; `MutationSyncError` evita reenvio de exclusão confirmada | Contratos e regras de ciclo de vida de sessões; confirmação do planejamento |
| Planejamento semanal: prévia e confirmação | **Implementada** na primeira fatia local | Validar ponta a ponta com API real e concluir revisão de UX, acessibilidade e estados raros | Prévia não persiste; confirmação usa a proposta original; conflito ou erro não reapresenta sucesso nem reenvia payload obsoleto | Demandas, disponibilidades, sessões existentes e decisões do ADR |
| Descoberta externa de concursos | **Implementada e integrada à `main` pelas PRs #28 e #29**: consulta, filtros, paginação, proveniência, revisão humana, importação explícita e identificação de origens já importadas | Validar os estados contra a API real e revisar a experiência em navegador real | Consulta não cria cadastros automaticamente; o usuário revisa e confirma; duplicidade é identificada; resultado incerto exige reconciliação antes de nova tentativa | GET `/api/concursos/descobertas`; GET `/api/concursos` para identificação/reconciliação; POST `/api/concursos/descobertas/{identificadorExterno}/importar`; backend e proveniência integrados pelas PRs #26 e #27 |
| Gestão de concursos cadastrados internamente | **Implementada e integrada à `main` (PR #30)**: consulta, pesquisa, detalhes, cadastro e edição, com preservação da proveniência; exclusão implementada nesta branch a partir dos detalhes, com aviso de cascata sobre disciplinas, tópicos, subtópicos e proveniência local (catálogo externo não é excluído) e resultado incerto reconciliado por consulta individual, com decisões explícitas precedidas de nova consulta | Validar ponta a ponta contra a API real e revisar a experiência em navegador real | Usuário consulta, pesquisa, cadastra, edita e exclui concursos; resultados incertos de cadastro/edição podem ser reconciliados ou ter o acompanhamento encerrado explicitamente, mediante aviso de risco, e o de exclusão só se encerra pela decisão de manter após nova consulta; referências externas são preservadas na edição e removidas localmente na exclusão | GET `/api/concursos`, GET `/api/concursos/{id}`, POST `/api/concursos`, PUT `/api/concursos/{id}` e DELETE `/api/concursos/{id}` |
| Disciplinas de edital | **Implementada e integrada à `main`** (PRs #31, #32 e #34): consulta, cadastro, edição e exclusão, com cadastro liberado durante exclusão/edição incerta de outra disciplina, resolução explícita por disciplina e tratamento de falha de persistência do acompanhamento (aviso global, bloqueio até reconhecimento e proteção em memória) | Validar ponta a ponta contra a API real e revisar a experiência em navegador real | Disciplinas são gerenciáveis dentro de um concurso quando incluídas | Concursos; contratos de disciplinas |
| Tópicos e subtópicos de edital | **Implementada e integrada à `main` (PR #35)**: árvore hierárquica a partir da lista plana da API, cadastro de tópicos/subtópicos, edição com mudança de hierarquia, exclusão em cascata com aviso, resultados incertos acompanhados por registro (região protegida delimitada, liberação explícita de exclusões e resolução explícita de edições — usar dados atuais ou reaplicar, sempre com nova consulta) e `MutationSyncError` sem reenvio | Validar ponta a ponta contra a API real e revisar a experiência em navegador real | Usuário consegue consultar e alterar a árvore sem violar as validações da API; pendências incertas são resolvidas explicitamente, sem repetição automática | Disciplinas; contratos de tópicos; enum textual específico do contrato |
| Cadernos de estudo | **Gestão implementada** (decisão registrada em 13/12/2026 de incluir os cadernos no escopo da Web como seção independente de consulta, cadastro, edição e exclusão com confirmação, sem vínculo com concursos, disciplinas ou tópicos; resultados incertos acompanhados em memória, sem repetição automática e com decisões explícitas precedidas de nova consulta). **Conteúdo interno integrado à `main` (PR #44)** e **workspace integrado à `main` (PR #45)** e **gestão de anotações integrada à `main` (PR #46, Entrega 3)**; **validação integrada aprovada em 14/12/2026** (API e PostgreSQL reais no banco descartável `cadernoatlas_test`, com a Web no navegador executando o fluxo completo de caderno, seção e anotação, persistência após recarregar e exclusões em cascata): seções e anotações em Markdown com CRUD aninhado, cascata e integridade de IDs na API; na Web, gestão de seções e de anotações com resultados incertos reconciliados, editor visual (Tiptap) como modo padrão, edição direta em Markdown como alternativa e leitura formatada (react-markdown + remark-gfm, sem HTML arbitrário); o formato persistido continua sendo Markdown, preservando o conteúdo exatamente e com proteção de rascunhos; imagens em Markdown são preservadas na edição visual (imagem dentro de link perde o link, com aviso no formulário), e nota de rodapé, entidade HTML nomeada e subscrito com `~` único só no modo Markdown, com aviso no formulário | Revisão com teclado, leitor de tela e viewports reais (pendente); vínculos com concursos, disciplinas ou tópicos dependem de decisão de produto | Usuário consulta, cadastra, edita e exclui cadernos respeitando os limites do contrato; incerteza exige reconciliação e decisão explícita antes de qualquer nova mutação. No workspace, seções e anotações são gerenciáveis com resultados incertos reconciliados, sem carregar o Markdown na listagem, sem perda silenciosa de rascunhos e com o conteúdo preservado exatamente | Endpoints de cadernos (`GET/POST /api/cadernos`, `GET/PUT/DELETE /api/cadernos/{id}`) e de seções e anotações (`/api/cadernos/{cadernoId}/secoes[/{secaoId}]` e `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes[/{anotacaoId}]`, contratos na seção 8 de [endpoints.md](endpoints.md)) |
| Endpoints de desenvolvimento e suporte, como `/_dev/database-check` | **Adiada deliberadamente** | Não expor infraestrutura na interface de usuário; documentar qualquer uso operacional separadamente | Nenhuma tela de produto depende de endpoint de suporte ou revela detalhes de infraestrutura | Ambiente de desenvolvimento e operação da API |

Nenhuma ausência foi tratada silenciosamente como irrelevante. Os grupos
marcados como não iniciados ou parciais exigem uma decisão de escopo quando a
funcionalidade for destinada ao usuário final. A conclusão funcional só poderá
ser declarada depois que cada linha tiver implementação utilizável ou
justificativa registrada.

## 4. Fases de implementação e validação

As fases abaixo não têm datas arbitrárias. Uma fase só avança quando seus
pré-requisitos e critérios objetivos forem atendidos.

### Fase 0 — Fechar o escopo funcional da Web

**Objetivo:** decidir quais grupos da tabela de inventário pertencem à
interface concluída e quais serão justificadamente excluídos.

**Escopo:** tarefas, sessões, concursos, disciplinas, tópicos, subtópicos e
cadernos; confirmar também a necessidade de telas além da primeira fatia de
planejamento.

**Pré-requisitos:** estado atual do frontend, contratos em
[endpoints.md](endpoints.md), escopo do MVP da API em
[escopo-mvp.md](escopo-mvp.md) e decisões do ADR.

**Critérios de aceitação:**

1. Cada linha do inventário tem decisão `incluída`, `excluída com justificativa`
   ou `adiada`.
2. A decisão não altera retroativamente o escopo original da API.
3. Dependências entre grupos estão registradas antes da implementação.

**Testes/verificações:** revisão dos controllers, contratos e fluxos
existentes; atualização deste inventário quando uma decisão for tomada.

**Conclusão da fase:** não há grupo de usuário final sem responsável,
dependência ou decisão de escopo.

### Fase 1 — Consolidar a fatia de demandas, disponibilidade e planejamento

**Objetivo:** transformar o fluxo local já implementado em uma fatia
verificada contra a API real.

**Escopo:** demandas priorizadas e gerenciadas, disponibilidade semanal,
prévia, confirmação, recuperação de erros, navegação e estados vazios.

**Pré-requisitos:** Fase 0; API em execução com os contratos documentados;
ambiente de teste seguro.

**Critérios de aceitação:**

1. A tela consulta os endpoints corretos e não duplica a priorização ou o
   algoritmo de alocação.
2. Criação e edição de demandas e criação de disponibilidade respeitam
   enums, campos opcionais, validações e erros do contrato.
3. A prévia não cria sessões e a confirmação envia os valores recebidos sem
   transformá-los.
4. `400`, `409`, `5xx`, falha de rede, vazio e carregamento têm tratamentos
   distintos e recuperáveis.

**Testes/verificações:** testes de interface existentes e lacunas relevantes;
execução do `test:run`, `lint` e `build`; uma verificação contra a API real sem
apontar para banco inadequado.

**Conclusão da fase:** a primeira fatia passa por um fluxo ponta a ponta
controlado e não possui pendência conhecida que impeça seu uso previsto.

### Fase 2 — Tarefas, sessões e agenda de estudo

**Objetivo:** cobrir os recursos de estudo que sustentam o planejamento, caso
a Fase 0 os inclua na interface final.

**Escopo:** tarefas vinculadas a demandas; consulta e operações escolhidas
para sessões; visualização de sessões confirmadas; consistência entre
situações da API e ações habilitadas.

**Pré-requisitos:** Fase 1; decisão de escopo da Fase 0; contratos e regras de
tarefas e sessões; definição de uma navegação que não confunda prévia com
sessão persistida.

**Critérios de aceitação:**

1. Uma tarefa é sempre apresentada no contexto da demanda correta.
2. A interface não permite ações incompatíveis com o estado da demanda ou da
   sessão e comunica rejeições da API.
3. Sessões confirmadas podem ser identificadas como persistidas, sem
   atribuir conclusão automática à demanda ou à tarefa.
4. A interface não duplica a unidade de planejamento definida no ADR.

**Testes/verificações:** testes de ciclo de vida, estados vazios, `400`,
`404`, `409`, falha de rede e prevenção de ações duplicadas; verificação
contra a API real quando o fluxo estiver implementado.

**Conclusão da fase:** todas as operações incluídas na decisão da Fase 0 têm
fluxo utilizável e testes correspondentes.

### Fase 3 — Vertical de concursos, editais e cadernos

**Objetivo:** implementar ou encerrar com justificativa os grupos legados de
organização de concursos e estudos.

**Escopo:** gestão interna de concursos, disciplinas, tópicos/subtópicos e
cadernos, somente nas operações aprovadas na Fase 0. Consulta, revisão humana
e importação explícita de descobertas externas estão integradas à `main` pelas
PRs #28 e #29. Consulta, pesquisa, cadastro e edição de concursos internos
estão integrados à `main` pela PR #30. Consulta, cadastro, edição e exclusão
de disciplinas do edital estão integrados à `main` (PRs #31, #32 e #34).
O acompanhamento de edições e exclusões incertas de disciplinas vive
normalmente no `sessionStorage` da aba; se a leitura, a gravação ou a
remoção falharem, ele passa a existir apenas em memória na montagem
atual, sem garantia de recuperação após recarregar a página — o painel
exibe aviso global, bloqueia as alterações até o reconhecimento do
aviso (consultar pendências e voltar continuam disponíveis) e mantém a
proteção das pendências conhecidas em memória. Não é persistência
permanente, e uma pendência removida ou atualizada sem gravação pode
reaparecer ao recarregar.
Consulta, cadastro, edição e exclusão de tópicos e subtópicos estão
integrados à `main` pela PR #35, incluindo a resolução explícita de
resultados incertos por registro: exclusões com região protegida
delimitada e liberação mediante aviso de risco, e edições com as
decisões de usar os dados atuais do servidor ou reaplicar as
alterações, sempre com nova consulta e revalidação da hierarquia.
A exclusão de concursos foi implementada a partir dos detalhes, com
confirmação dos efeitos em cascata sobre disciplinas, tópicos,
subtópicos e proveniência local (sem excluir o registro do catálogo
externo), acompanhamento em memória de resultado incerto sem repetição
automática, reconciliação por consulta individual, decisões de manter ou
excluir novamente precedidas de nova consulta e `MutationSyncError` sem
novo DELETE quando a lista falha após a confirmação; sincronização
automática é evolução futura. A validação ponta a ponta contra a API real e a
revisão em navegador real continuam pendentes (Fase 4); a interface
não está declarada concluída.
Em 13/12/2026 foi registrada a decisão de incluir os cadernos de estudo
no escopo da Web e implementada a gestão de cadernos como seção
independente: consulta na ordenação da API, cadastro, edição e exclusão
com confirmação, respeitando os limites do contrato (título de 2 a 150
caracteres após aparar espaços, descrição opcional de até 1000
caracteres enviada como `null` quando vazia). Resultados incertos de
cadastro (linha de base de IDs e candidatos sem escolha automática),
edição (usar dados atuais do servidor ou reaplicar as alterações) e
exclusão (manter o caderno ou excluir novamente) são acompanhados
somente em memória, com a página montada ao navegar entre seções e
aviso de que recarregar encerra o acompanhamento local sem cancelar a
requisição original; as decisões de edição e exclusão exigem nova
consulta individual, o aceite de uma possível correspondência de
cadastro reconfirma o candidato na lista, e falha de atualização da
lista após mutação confirmada gera
`MutationSyncError`, sem repetição. A Entrega 1 implementou na API o
conteúdo interno (seções e anotações em Markdown) e foi integrada à
`main` pela PR #44, com a migration aplicada no desenvolvimento. A
Entrega 2 implementou o workspace de conteúdo na própria seção de
cadernos, sem navegação ou URLs novas, e foi integrada pela PR #45:
gestão de seções com o mesmo padrão de resultados incertos,
confirmações de exclusão em cascata do caderno e da seção, listagem
de resumos de anotações e detalhe sob demanda, preservando o
Markdown original e o contexto ao voltar à listagem. A Entrega 3
adicionou criação, edição e exclusão de anotações no workspace e foi
integrada à `main` pela PR #46, com
editor visual (Tiptap) como modo padrão, edição direta em Markdown
em textarea monoespaçado como alternativa e leitura formatada via
react-markdown + remark-gfm (sem HTML arbitrário); imagens em
Markdown são preservadas na edição visual (imagem dentro de link
perde o link, com aviso no formulário), HTML arbitrário bloqueia a
edição visual da anotação (edição só no modo Markdown, com o
original preservado exatamente), e nota de rodapé,
entidade HTML nomeada e subscrito com `~` único só são preservados
no modo Markdown, com aviso no formulário. Validação em code points,
proteção de rascunhos e o mesmo tratamento de resultados incertos. Não foram
implementados anexos, pastas, tags, favoritos, vínculo com concursos,
disciplinas ou tópicos — dependem de decisão de produto. A separação
por usuário foi entregue depois, na API, pela identidade autenticada
(isolamento concluído e testado em todos os agregados, E3, com login
na Web no E4): cada usuário só enxerga os próprios registros, sem
interface de gestão de usuários e sem liberação do segundo usuário,
que segue pendente de decisão explícita e da preparação operacional. A Entrega 4 validou o fluxo de forma integrada em
14/12/2026: categoria PostgreSQL aprovada no banco descartável
`cadernoatlas_test`, API apontada a esse banco somente pela variável de
sessão (sem tocar o banco de desenvolvimento) e a Web no navegador
executando criação de caderno, seção e anotação no editor visual,
alternância para o modo Markdown, salvamento, recarregamento com
persistência conferida, edição com tabela, bloqueio da edição visual
diante de HTML arbitrário e exclusões em cascata até apagar o caderno de
teste. Seguem pendentes a revisão com teclado e leitor de tela reais e a
conferência de viewports reais; entre os menores conhecidos estão o
bundle da Web sem lazy loading (cerca de 1,3 MB), o título de nível 1 da
anotação na hierarquia de cabeçalhos da página e o carregamento de
imagens externas referenciadas no Markdown.

**Pré-requisitos:** Fase 0; decisões de navegação; dependências entre
concurso, disciplina e tópico; definição de como cadernos se relacionam com
as telas existentes.

**Critérios de aceitação:**

1. Recursos dependentes não podem ser criados sem o contexto exigido.
2. A árvore de tópicos preserva ordenação, hierarquia e validações do backend.
3. Estados de vazio, carregamento, validação e erro são utilizáveis.
4. Qualquer operação não exposta na Web tem justificativa registrada no
   inventário.

**Testes/verificações:** testes de integração de cada fluxo incluído,
validação dos contratos e revisão de navegação/acessibilidade.

**Conclusão da fase:** a vertical incluída está utilizável ou cada exclusão
foi explicitamente aprovada e documentada.

### Fase 4 — Validação integrada e qualidade de conclusão

**Objetivo:** validar o frontend como produto utilizável, não apenas como
componentes isolados.

**Escopo:** cobertura final, navegador real, responsividade, acessibilidade,
contratos, estados de erro, lint, typecheck, build e CI.

**Pré-requisitos:** todas as fases funcionais incluídas concluídas.

**Critérios de aceitação:**

1. Fluxos principais passam de ponta a ponta contra uma API e banco de teste
   apropriados.
2. Testes cobrem sucesso, vazio, carregamento, validação, `404`, `409`,
   `5xx`, rede e duplo envio onde aplicável.
3. Navegação por teclado, foco, nomes acessíveis e mensagens de estado são
   verificáveis em navegador real.
4. `npm run test:run`, `npm run lint`, `npm run typecheck` e `npm run build`
   passam localmente, e o workflow do frontend passa no CI.

**Testes/verificações:** executar os comandos definidos em
[`package.json`](../src/CadernoAtlas.Web/package.json), revisar os resultados
do workflow e repetir os fluxos críticos após qualquer correção.

**Conclusão da fase:** não restam pendências funcionais conhecidas que
impeçam o uso previsto e os critérios da seção 5 estão comprovados.

### Fase 5 — Conclusão funcional antes da implantação

**Objetivo:** registrar a decisão de que o frontend está funcionalmente
concluído, sem misturar essa decisão com hospedagem.

**Escopo:** checklist final do inventário, evidências de testes e validações,
pendências aceitas e fontes documentais.

**Pré-requisitos:** Fase 4 concluída.

**Critérios de aceitação:**

1. Todos os grupos relevantes da API foram avaliados.
2. Toda funcionalidade de usuário final está utilizável ou tem exclusão
   justificada.
3. Os fluxos principais foram validados ponta a ponta.
4. Contratos são respeitados e regras de negócio não foram duplicadas no
   frontend.
5. Estados de erro, carregamento e ausência de dados estão tratados.
6. Testes, lint, typecheck, build e CI passaram.
7. Não há pendência funcional conhecida que impeça o uso previsto.

**Testes/verificações:** preencher a evidência de cada item, revisar o
inventário e conferir o diff e o estado do Git.

**Conclusão da fase:** somente após todos os itens acima estarem comprovados
o produto poderá entrar na análise de implantação.

### Fase 6 — Implantação, deliberadamente adiada

Esta fase não será executada neste roadmap. Depois da conclusão funcional,
será necessário analisar alternativas de hospedagem, publicação, domínio,
configuração de produção, observabilidade, segurança e custo inicial. Não há
provedor escolhido, infraestrutura criada ou deploy autorizado por este
documento.

## 5. Checklist verificável de conclusão funcional

O frontend só pode ser considerado pronto para a etapa de implantação quando
todos os itens forem marcados com evidência:

- [ ] Todos os grupos de endpoints destinados ao usuário final foram
      implementados ou excluídos com justificativa.
- [ ] O inventário registra o estado, o trabalho restante, a aceitação e as
      dependências de cada grupo.
- [ ] Demandas, disponibilidades e planejamento respeitam os contratos reais.
- [ ] Tarefas, sessões, concursos, editais e cadernos foram decididos e
      tratados conforme o escopo aprovado.
- [ ] Os fluxos principais foram validados ponta a ponta com ambiente seguro.
- [ ] A prévia não é confundida com persistência e a confirmação usa a
      proposta original.
- [ ] Não há duplicação indevida de regras de negócio no frontend.
- [ ] Carregamento, vazio, validação, erro de rede, `400`, `404`, `409` e
      `5xx` são tratados onde aplicável.
- [ ] Navegação, teclado, foco, responsividade e mensagens de estado foram
      revisados em navegador real.
- [ ] Testes relevantes, `npm run lint`, `npm run typecheck`, `npm run build`
      e o CI do frontend passam.
- [ ] Não há pendência funcional conhecida que impeça o uso previsto.
- [ ] A implantação continua separada desta conclusão e permanece sujeita a
      uma análise futura de alternativas e custo.

## 6. Referências de implementação

### Frontend e testes

- [`App.tsx`](../src/CadernoAtlas.Web/src/App.tsx)
- [`ContestDiscoveryPage.tsx`](../src/CadernoAtlas.Web/src/pages/ContestDiscoveryPage.tsx)
- [`ContestDiscoveryPanel.tsx`](../src/CadernoAtlas.Web/src/features/contest-discovery/ContestDiscoveryPanel.tsx)
- [`useContestDiscoveries.ts`](../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries.ts)
- [`ContestManagementPage.tsx`](../src/CadernoAtlas.Web/src/pages/ContestManagementPage.tsx)
- [`ContestManagementPanel.tsx`](../src/CadernoAtlas.Web/src/features/contest-management/ContestManagementPanel.tsx)
- [`ContestForm.tsx`](../src/CadernoAtlas.Web/src/features/contest-management/ContestForm.tsx)
- [`contestManagementTypes.ts`](../src/CadernoAtlas.Web/src/features/contest-management/contestManagementTypes.ts)
- [`useContestManagement.ts`](../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement.ts)
- [`useContestManagementMutations.ts`](../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations.ts)
- [`CadernosPage.tsx`](../src/CadernoAtlas.Web/src/pages/CadernosPage.tsx)
- [`CadernosPanel.tsx`](../src/CadernoAtlas.Web/src/features/study-notebooks/CadernosPanel.tsx)
- [`CadernoForm.tsx`](../src/CadernoAtlas.Web/src/features/study-notebooks/CadernoForm.tsx)
- [`cadernoTypes.ts`](../src/CadernoAtlas.Web/src/features/study-notebooks/cadernoTypes.ts)
- [`useCadernos.ts`](../src/CadernoAtlas.Web/src/features/study-notebooks/useCadernos.ts)
- [`useCadernoMutations.ts`](../src/CadernoAtlas.Web/src/features/study-notebooks/useCadernoMutations.ts)
- [`PlanningPreview.tsx`](../src/CadernoAtlas.Web/src/features/planning/PlanningPreview.tsx)
- [`ManageDemandsPanel.tsx`](../src/CadernoAtlas.Web/src/features/demands/ManageDemandsPanel.tsx)
- [`CreateDemandForm.tsx`](../src/CadernoAtlas.Web/src/features/demands/CreateDemandForm.tsx)
- [`CreateAvailabilityForm.tsx`](../src/CadernoAtlas.Web/src/features/availability/CreateAvailabilityForm.tsx)
- [`StudySessionsPanel.tsx`](../src/CadernoAtlas.Web/src/features/study-sessions/StudySessionsPanel.tsx)
- [`StudySessionDetail.tsx`](../src/CadernoAtlas.Web/src/features/study-sessions/StudySessionDetail.tsx)
- [`StudySessionForm.tsx`](../src/CadernoAtlas.Web/src/features/study-sessions/StudySessionForm.tsx)
- [`studySessionTypes.ts`](../src/CadernoAtlas.Web/src/features/study-sessions/studySessionTypes.ts)
- [`useStudySessionMutations.ts`](../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionMutations.ts)
- [`useStudySessionUncertainTransitions.ts`](../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainTransitions.ts)
- [`useStudySessionUncertainDeletions.ts`](../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainDeletions.ts)
- [`demands.test.jsx`](../tests/CadernoAtlas.Web.Tests/demands/demands.test.jsx)
- [`demandTasks.test.jsx`](../tests/CadernoAtlas.Web.Tests/demand-tasks/demandTasks.test.jsx)
- [`availability.test.jsx`](../tests/CadernoAtlas.Web.Tests/availability/availability.test.jsx)
- [`planning.test.jsx`](../tests/CadernoAtlas.Web.Tests/planning/planning.test.jsx)
- [`StudySessions.list.test.jsx`](../tests/CadernoAtlas.Web.Tests/study-sessions/StudySessions.list.test.jsx)
- [`StudySessions.create.test.jsx`](../tests/CadernoAtlas.Web.Tests/study-sessions/StudySessions.create.test.jsx)
- [`StudySessions.transitions.test.jsx`](../tests/CadernoAtlas.Web.Tests/study-sessions/StudySessions.transitions.test.jsx)
- [`StudySessions.delete.test.jsx`](../tests/CadernoAtlas.Web.Tests/study-sessions/StudySessions.delete.test.jsx)
- [`contestDiscoveryUi.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-discovery/contestDiscoveryUi.test.jsx)
- [`contestManagementUi.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-management/contestManagementUi.test.jsx)
- [`contestManagementHooks.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-management/contestManagementHooks.test.jsx)
- [`contestDisciplinesPanel.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-disciplines/contestDisciplinesPanel.test.jsx)
- [`contestDisciplinesIntegration.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-disciplines/contestDisciplinesIntegration.test.jsx)
- [`contestTopicsPanel.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-topics/contestTopicsPanel.test.jsx)
- [`contestTopicsIntegration.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-topics/contestTopicsIntegration.test.jsx)
- [`contestTopicTree.test.jsx`](../tests/CadernoAtlas.Web.Tests/contest-topics/contestTopicTree.test.jsx)
- [`contestDiscoveryHooks.test.jsx`](../tests/CadernoAtlas.Web.Tests/hooks/contestDiscoveryHooks.test.jsx)
- [`useDemandMutations.test.jsx`](../tests/CadernoAtlas.Web.Tests/hooks/useDemandMutations.test.jsx)
- [`useStudySessions.test.jsx`](../tests/CadernoAtlas.Web.Tests/hooks/useStudySessions.test.jsx)
- [`useStudySessionsData.test.jsx`](../tests/CadernoAtlas.Web.Tests/hooks/useStudySessionsData.test.jsx)
- [`useContestDisciplineMutations.test.jsx`](../tests/CadernoAtlas.Web.Tests/hooks/useContestDisciplineMutations.test.jsx)
- [`useContestTopicMutations.test.jsx`](../tests/CadernoAtlas.Web.Tests/hooks/useContestTopicMutations.test.jsx)
- [`useCadernoMutations.test.jsx`](../tests/CadernoAtlas.Web.Tests/hooks/useCadernoMutations.test.jsx)
- [`cadernosPanel.test.jsx`](../tests/CadernoAtlas.Web.Tests/cadernos/cadernosPanel.test.jsx)
- [`cadernosIntegration.test.jsx`](../tests/CadernoAtlas.Web.Tests/cadernos/cadernosIntegration.test.jsx)
- [`helpers/`](../tests/CadernoAtlas.Web.Tests/helpers/)

### API e decisões

- [Contratos e endpoints da API](endpoints.md)
- [ADR do planejamento semanal](adr/001-planejamento-semanal-mvp.md)
- [Escopo do MVP original da API](escopo-mvp.md)
- [Índice da documentação](README.md)
