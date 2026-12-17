# Documentação dos Endpoints da API — CadernoAtlas

Este documento descreve detalhadamente todos os endpoints HTTP implementados na API do **CadernoAtlas**, com suas respectivas rotas, parâmetros, exemplos de requisição e resposta, códigos de status e regras de negócio.

---

## Sumário

1. [Convenções Gerais](#convenções-gerais)
2. [Demandas Acadêmicas](#1-demandas-acadêmicas)
3. [Tarefas de Demandas Acadêmicas](#2-tarefas-de-demandas-acadêmicas)
4. [Sessões de Estudo](#3-sessões-de-estudo)
5. [Disponibilidades de Estudo](#4-disponibilidades-de-estudo)
6. [Concursos Públicos](#5-concursos-públicos)
7. [Disciplinas do Edital](#6-disciplinas-do-edital)
8. [Tópicos e Subtópicos do Edital](#7-tópicos-e-subtópicos-do-edital)
9. [Cadernos de Estudo](#8-cadernos-de-estudo)
10. [Planejamento Semanal](#9-planejamento-semanal)
11. [Endpoints de Desenvolvimento e Suporte](#10-endpoints-de-desenvolvimento-e-suporte)
12. [Autenticação](#11-autenticação)

---

## Convenções Gerais

- **Autenticação:** todos os endpoints exigem login por cookie
  (`CadernoAtlas.Auth`, HttpOnly, SameSite=Lax, 7 dias deslizante),
  exceto `POST /api/auth/login` e os health checks. Sem sessão, a
  resposta é `401`. Não há cadastro público: `/register` responde
  `404`, anônimo ou autenticado. O isolamento por proprietário está
  concluído e testado em todos os agregados (registro de outro dono
  responde o mesmo `404` de inexistente); o segundo usuário ainda
  não foi liberado e segue pendente de decisão explícita e da
  preparação operacional, mesmo com o rate limiting no login entregue e a
  verificação fictícia de hash contra enumeração temporal de
  contas (uma verificação de senha por tentativa, inclusive para
  e-mail inexistente). Operações de escrita (POST/PUT/PATCH/DELETE) exigem o
  token antiforgery de `GET /api/auth/csrf` no header
  `X-CSRF-TOKEN`, com o cookie antiforgery correspondente; sem ele,
  a resposta é `400`.

- **Formato de Dados:** Todas as requisições e respostas utilizam `application/json`.
- **Datas:**
  - Campos do tipo `DateOnly` utilizam o formato `yyyy-MM-dd` (ex.: `"2026-11-10"`).
  - Campos de carimbo temporal (`DateTime`) são retornados em formato ISO 8601 UTC (ex.: `"2026-10-16T15:00:00Z"`).
- **Serialização de Enums:** O comportamento padrão do `System.Text.Json` é
  serializar enums como números. Como `Program.cs` registra
  `AddControllersWithViews()` sem um conversor global, os campos de enum dos
  contratos são numéricos no JSON quando nenhum conversor local se aplica. A
  exceção confirmada está em `CriarTopicoEditalRequest.Status` e
  `AtualizarTopicoEditalRequest.Status`, que usam
  `JsonStringEnumConverter` e aceitam valores textuais como `"Pendente"`.
  `TopicoEditalResponse.Status` também aparece como texto porque essa
  propriedade do DTO de resposta é declarada como `string`, não como enum.
  Essa representação JSON é independente da persistência: o
  `AppDbContext` usa `HasConversion<string>()` para armazenar enums como texto
  no PostgreSQL, mas essa conversão do Entity Framework não altera a
  serialização JSON.
- **Respostas de Erro:** Falhas de validação de modelo e regras de negócio retornam objetos com o padrão `ProblemDetails` do ASP.NET Core (RFC 7807), incluindo campos como `title`, `detail`, `status` e `errors`.

---

## 1. Demandas Acadêmicas

Representa compromissos e entregas acadêmicas (provas, trabalhos, atividades de APG, TCC). Centraliza prazos, nível de importância e estimativa de esforço.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/demandas-academicas` | Listar demandas acadêmicas com suporte a filtros combináveis. |
| `GET` | `/api/demandas-academicas/priorizadas` | Listar demandas ativas ordenadas por urgência, prazo e importância, com justificativas legíveis. |
| `GET` | `/api/demandas-academicas/{id}` | Obter detalhes de uma demanda específica pelo identificador. |
| `POST` | `/api/demandas-academicas` | Criar uma nova demanda acadêmica. |
| `PUT` | `/api/demandas-academicas/{id}` | Atualizar dados e situação de uma demanda existente. |

> **Nota de integridade:** O recurso de demandas acadêmicas **não** disponibiliza endpoint `DELETE`. Para preservar o histórico acadêmico do estudante, demandas canceladas ou descontinuadas devem ter sua situação alterada para `Cancelada`.

### Parâmetros de Consulta (`GET /api/demandas-academicas`)

| Parâmetro | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `situacao` | `string` | Não | Filtra por situação: `Pendente`, `EmAndamento`, `Concluida` ou `Cancelada`. |
| `tipo` | `string` | Não | Filtra por tipo: `Prova`, `Trabalho`, `APG`, `TCC` ou `Outro`. |
| `importancia` | `string` | Não | Filtra por importância: `Baixa`, `Media` ou `Alta`. |
| `prazoAte` | `string` | Não | Limite máximo de prazo no formato estrito `yyyy-MM-dd`. Retorna `400 Bad Request` se a data for inválida. |

### Regras de Negócio
- **Isolamento por proprietário:** listagens (incluindo `/priorizadas`), consulta e atualização são escopadas ao usuário autenticado. Demanda de outro proprietário responde `404 NotFound`, indistinguível de inexistente; o `400` de concluir com tarefas em aberto só existe para o dono.
- **Conclusão de Demanda:** Uma demanda não pode ser atualizada para `Concluida` se ainda possuir tarefas vinculadas com situação `Pendente` ou `EmAndamento`. Caso tente, a API retorna `400 Bad Request`.
- **Esforço Estimado:** Quando informado, deve ser um número inteiro maior que zero (minutos). O campo pode ser omitido quando a estimativa ainda não estiver disponível.
- **Priorização Determinística (`/priorizadas`):**
  - Considera apenas demandas em situação `Pendente` ou `EmAndamento`.
  - A data de referência ("hoje") é calculada convertendo o instante atual UTC para o fuso horário configurado na aplicação (`America/Sao_Paulo` por padrão).
  - Ordenação multicritério:
    1. Faixa de urgência: `Atrasada` (0) > `Vence hoje` (1) > `Até 3 dias` (2) > `Até 7 dias` (3) > `Até 14 dias` (4) > `Prazo distante` (5) > `Sem prazo definido` (6);
    2. Prazo mais próximo (`Prazo` ascendente; valores nulos ao final);
    3. Importância decrescente (`Alta` > `Media` > `Baixa`);
    4. Situação (`EmAndamento` tem precedência sobre `Pendente`);
    5. Título alfabético e `Id` para desempate estável.
  - Retorna o cálculo de `diasAtePrazo`, a `faixaUrgencia` e uma `justificativa` explicável em linguagem natural.

### Exemplos

#### Criar Demanda (`POST /api/demandas-academicas`)

**Requisição:**
```json
{
  "titulo": "Entrega do Relatório de Estágio",
  "descricao": "Elaborar o relatório final e colher assinaturas da coordenação",
  "tipo": 1,
  "prazo": "2026-11-10",
  "importancia": 2,
  "esforcoEstimadoMinutos": 180
}
```

**Resposta (`201 Created`):**
```json
{
  "id": 1,
  "titulo": "Entrega do Relatório de Estágio",
  "descricao": "Elaborar o relatório final e colher assinaturas da coordenação",
  "tipo": 1,
  "prazo": "2026-11-10",
  "importancia": 2,
  "esforcoEstimadoMinutos": 180,
  "situacao": 0,
  "criadoEm": "2026-10-16T15:00:00Z"
}
```

#### Listar Priorizadas (`GET /api/demandas-academicas/priorizadas`)

**Resposta (`200 OK`):**
```json
[
  {
    "demanda": {
      "id": 1,
      "titulo": "Entrega do Relatório de Estágio",
      "descricao": "Elaborar o relatório final e colher assinaturas da coordenação",
      "tipo": 1,
      "prazo": "2026-10-18",
      "importancia": 2,
      "esforcoEstimadoMinutos": 180,
      "situacao": 0,
      "criadoEm": "2026-10-16T15:00:00Z"
    },
    "faixaUrgencia": "Até 3 dias",
    "diasAtePrazo": 2,
    "justificativa": "Prazo em 2 dias; importância alta; situação pendente."
  }
]
```

### Códigos de Retorno
- `200 OK`: Consulta ou atualização realizada com sucesso.
- `201 Created`: Demanda cadastrada com sucesso (com cabeçalho `Location`).
- `400 Bad Request`: Parâmetro de data inválido, falha de validação de modelo (ex.: título com menos de 2 caracteres) ou tentativa de concluir demanda com tarefas em aberto.
- `404 NotFound`: Demanda não encontrada pelo `id` ou pertencente a outro proprietário.

---

## 2. Tarefas de Demandas Acadêmicas

Tarefas representam etapas menores e executáveis necessárias para o cumprimento de uma demanda acadêmica.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/demandas-academicas/{demandaId}/tarefas` | Listar tarefas de uma demanda, ordenadas por `Ordem` e `Id`. |
| `GET` | `/api/demandas-academicas/{demandaId}/tarefas/{tarefaId}` | Obter uma tarefa específica de uma demanda. |
| `POST` | `/api/demandas-academicas/{demandaId}/tarefas` | Criar uma nova tarefa vinculada à demanda. |
| `PUT` | `/api/demandas-academicas/{demandaId}/tarefas/{tarefaId}` | Atualizar dados, ordem e situação de uma tarefa. |
| `DELETE` | `/api/demandas-academicas/{demandaId}/tarefas/{tarefaId}` | Excluir uma tarefa vinculada à demanda. |

### Regras de Negócio
- **Isolamento por proprietário:** todas as operações são escopadas ao usuário autenticado, via demanda pai. Demanda ou tarefa de outro proprietário responde `404 NotFound`, indistinguível de inexistente; os `409` de demanda finalizada só existem para o dono.
- **Demanda Finalizada Bloqueada:** Não é permitido adicionar novas tarefas em uma demanda cuja situação seja `Concluida` ou `Cancelada` (`409 Conflict`).
- **Bloqueio de Alterações:** Não é permitido editar ou excluir tarefas vinculadas a uma demanda cuja situação seja `Concluida` ou `Cancelada` (`409 Conflict`). A demanda deve ser reaberta primeiro.
- **Sequenciamento Automático:** Ao criar uma tarefa, o sistema calcula automaticamente o campo `Ordem` como o próximo valor incremental disponível (`ultimaOrdem + 1`).
- **Reposicionamento:** Ao atualizar `Ordem` via `PUT`, a posição solicitada é limitada ao intervalo válido de `0` a `N - 1`, onde `N` é a quantidade de tarefas da demanda. A tarefa é movida para essa posição e todas as tarefas da demanda são renumeradas continuamente de `0` a `N - 1`. A resposta contém a ordem efetiva persistida.
- **Normalização após Exclusão:** Ao excluir uma tarefa via `DELETE`, as tarefas restantes da demanda são renumeradas continuamente de `0` a `N - 1` em uma única transação atômica, mantendo a ordenação determinística por `Ordem` e `Id`.
- **Desvinculação de Sessões de Estudo:** Ao excluir uma tarefa, as sessões de estudo vinculadas a essa tarefa (`TarefaDemandaId`) são preservadas e têm seu vínculo removido (`TarefaDemandaId = NULL`), graças à configuração `OnDelete(DeleteBehavior.SetNull)` no relacionamento.
- **Valores de Situação:** `Pendente`, `EmAndamento`, `Concluida`.
- **Esforço estimado:** `esforcoEstimadoMinutos` é opcional, mas quando informado deve ser um inteiro maior que zero. A resposta inclui o mesmo campo; ele pode ser `null` para tarefas sem estimativa.

### Exemplos

#### Criar Tarefa (`POST /api/demandas-academicas/1/tarefas`)

**Requisição:**
```json
{
  "titulo": "Revisar introdução e objetivos",
  "descricao": "Adequar às normas ABNT",
  "esforcoEstimadoMinutos": 45
}
```

**Resposta (`201 Created`):**
```json
{
  "id": 1,
  "demandaAcademicaId": 1,
  "titulo": "Revisar introdução e objetivos",
  "descricao": "Adequar às normas ABNT",
  "ordem": 0,
  "esforcoEstimadoMinutos": 45,
  "situacao": 0
}
```

#### Atualizar Tarefa (`PUT /api/demandas-academicas/1/tarefas/1`)

**Requisição:**
```json
{
  "titulo": "Revisar introdução e objetivos",
  "descricao": "Adequar às normas ABNT",
  "ordem": 0,
  "esforcoEstimadoMinutos": 45,
  "situacao": 2
}
```

**Resposta (`200 OK`):** Retorna o objeto `TarefaDemandaResponse` atualizado.

### Códigos de Retorno
- `200 OK`: Consulta ou atualização bem-sucedida.
- `201 Created`: Tarefa criada com sucesso.
- `204 NoContent`: Tarefa excluída com sucesso.
- `400 Bad Request`: Dados inválidos (ex.: título menor que 2 caracteres ou situação inválida).
- `404 NotFound`: Demanda pai ou tarefa não encontrada.
- `409 Conflict`: Operação rejeitada porque a demanda pai está com situação `Concluida` ou `Cancelada`.

---

## 3. Sessões de Estudo

Representa blocos dedicados de estudo planejados e executados pelo estudante. Permite organizar horários previstos de dedicação, acompanhar a execução em tempo real, calcular o tempo efetivo de estudo e associar a atividade ao contexto de uma demanda acadêmica ou a uma tarefa específica.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/sessoes-estudo` | Listar todas as sessões de estudo cadastradas, ordenadas cronologicamente por `DataPlanejada`, `HoraInicioPlanejada` e `Id`. |
| `GET` | `/api/sessoes-estudo/{id}` | Obter detalhes de uma sessão de estudo específica pelo identificador. |
| `POST` | `/api/sessoes-estudo` | Criar uma nova sessão de estudo com situação inicial `Planejada`. |
| `PUT` | `/api/sessoes-estudo/{id}` | Atualizar dados de uma sessão de estudo existente (permitido apenas na situação `Planejada`). |
| `POST` | `/api/sessoes-estudo/{id}/iniciar` | Iniciar a sessão de estudo, alterando a situação para `EmAndamento` e registrando o instante real de início. |
| `POST` | `/api/sessoes-estudo/{id}/concluir` | Concluir uma sessão em andamento, registrando o instante de conclusão e calculando a duração real em minutos. |
| `POST` | `/api/sessoes-estudo/{id}/cancelar` | Cancelar uma sessão planejada ou em andamento, registrando o encerramento e calculando o tempo decorrido caso tenha sido iniciada. |
| `DELETE` | `/api/sessoes-estudo/{id}` | Excluir uma sessão de estudo (permitido apenas para sessões na situação `Planejada`). |

### Estados e Ciclo de Vida (`SituacaoSessaoEstudo`)

As sessões de estudo possuem um ciclo de vida estrito com quatro estados possíveis:

1. **`Planejada`** (`0`): Estado inicial atribuído na criação. A sessão possui data, horário de início e duração prevista, mas ainda não foi iniciada. Pode ser editada, iniciada, cancelada ou excluída fisicamente.
2. **`EmAndamento`** (`1`): Sessão ativada pelo endpoint `/iniciar`. O campo `inicioRealEm` é preenchido com o carimbo temporal UTC atual. Sessões em andamento não podem ser editadas nem excluídas; apenas concluídas ou canceladas.
3. **`Concluida`** (`2`): Sessão finalizada com sucesso pelo endpoint `/concluir`. O campo `concluidaEm` é registrado e a `duracaoRealMinutos` é calculada automaticamente com base no tempo decorrido. Fica bloqueada para qualquer alteração, cancelamento ou exclusão, preservando o histórico de estudo.
4. **`Cancelada`** (`3`): Sessão interrompida ou descontinuada pelo endpoint `/cancelar`. O campo `canceladaEm` é registrado. Se a sessão já estava `EmAndamento`, a `duracaoRealMinutos` transcorrida até o cancelamento é calculada e persistida. Fica bloqueada contra edições, reinício ou exclusão.

### Campos do DTO

#### Criação e Atualização (`CriarSessaoEstudoRequest` / `AtualizarSessaoEstudoRequest`)

| Campo | Tipo | Obrigatório | Restrições e Validações |
|---|---|---|---|
| `titulo` | `string` | Sim | Mínimo de 2 e máximo de 150 caracteres. Espaços no início e fim são removidos automaticamente. |
| `dataPlanejada` | `DateOnly` | Sim | Data planejada para a sessão no formato `yyyy-MM-dd`. |
| `horaInicioPlanejada` | `TimeOnly` | Sim | Horário previsto para início no formato `HH:mm` ou `HH:mm:ss`. |
| `duracaoPlanejadaMinutos` | `int` | Sim | Duração estimada em minutos. Faixa válida: entre `1` e `1440` minutos (1 dia). |
| `demandaAcademicaId` | `int?` | Não | Identificador de demanda acadêmica existente (`>= 1`). Mutuamente exclusivo com `tarefaDemandaId`. |
| `tarefaDemandaId` | `int?` | Não | Identificador de tarefa de demanda existente (`>= 1`). Mutuamente exclusivo com `demandaAcademicaId`. |
| `observacoes` | `string?` | Não | Anotações complementares. Máximo de 1000 caracteres. Textos em branco são convertidos para `null`. |

#### Resposta (`SessaoEstudoResponse`)

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | `int` | Identificador único da sessão de estudo. |
| `titulo` | `string` | Título da sessão de estudo. |
| `dataPlanejada` | `DateOnly` | Data planejada da sessão (`yyyy-MM-dd`). |
| `horaInicioPlanejada` | `TimeOnly` | Horário planejado de início (`HH:mm:ss`). |
| `duracaoPlanejadaMinutos` | `int` | Duração planejada em minutos. |
| `duracaoRealMinutos` | `int?` | Duração real apurada em minutos (`null` enquanto planejada; calculada após conclusão ou cancelamento de sessão iniciada). |
| `situacao` | `number` (`SituacaoSessaoEstudo`) | Situação atual no JSON (representação numérica do enum): `0` (`Planejada`), `1` (`EmAndamento`), `2` (`Concluida`) ou `3` (`Cancelada`). |
| `demandaAcademicaId` | `int?` | Identificador da demanda acadêmica vinculada (`null` se avulsa ou vinculada a tarefa). |
| `tarefaDemandaId` | `int?` | Identificador da tarefa vinculada (`null` se avulsa ou vinculada a demanda). |
| `observacoes` | `string?` | Observações da sessão. |
| `criadoEm` | `DateTime` | Carimbo temporal UTC de criação do registro. |
| `inicioRealEm` | `DateTime?` | Carimbo temporal UTC do momento em que a sessão foi iniciada. |
| `concluidaEm` | `DateTime?` | Carimbo temporal UTC do momento de conclusão da sessão. |
| `canceladaEm` | `DateTime?` | Carimbo temporal UTC do momento em que a sessão foi cancelada. |

### Regras de Negócio e Validações

- **Exclusividade e Opcionalidade de Vínculos:**
  - Uma sessão de estudo pode ser avulsa (sem vínculos), estar vinculada diretamente a uma **demanda acadêmica**, ou a uma **tarefa de demanda**.
  - Não é permitido informar simultaneamente `demandaAcademicaId` e `tarefaDemandaId`. A violação é rejeitada com `400 Bad Request` tanto na validação do payload (`IValidatableObject`) quanto no banco de dados (`CHECK constraint`: `CK_SessoesEstudo_VinculoUnico`).
- **Isolamento por Proprietário:** sessões são visíveis e operáveis
  apenas pelo dono; sessão de outro usuário responde o mesmo
  `404 Not Found` de inexistente em leitura, edição, transições e
  exclusão (nunca o `409` de transição), e a lista contém só as
  próprias. Vínculo com demanda ou tarefa de outro usuário responde
  o mesmo `400 Bad Request` de vínculo inexistente, com a mesma
  mensagem.
- **Validação de Existência dos Vínculos:**
  - Caso `demandaAcademicaId` seja informado, a API valida se a demanda existe no banco de dados. Caso não exista, retorna `400 Bad Request` (`"A demanda acadêmica informada não existe."`).
  - Caso `tarefaDemandaId` seja informado, a API valida se a tarefa existe no banco de dados. Caso não exista, retorna `400 Bad Request` (`"A tarefa informada não existe."`).
- **Integridade Referencial na Exclusão de Demandas ou Tarefas:**
  - As chaves estrangeiras com `DemandasAcademicas` e `TarefasDemanda` utilizam `OnDelete(DeleteBehavior.SetNull)` (`ReferentialAction.SetNull`). Se uma demanda ou tarefa vinculada for excluída, o vínculo na sessão de estudo correspondente torna-se nulo sem descartar o registro da sessão de estudo.
- **Edição Restrita a Sessões Planejadas:**
  - O endpoint `PUT /api/sessoes-estudo/{id}` só permite alterar sessões na situação `Planejada`. Tentativas de editar sessões em andamento, concluídas ou canceladas retornam `409 Conflict`.
- **Início de Sessão:**
  - Somente sessões na situação `Planejada` podem ser iniciadas (`POST /api/sessoes-estudo/{id}/iniciar`). Tentar iniciar uma sessão que já esteja em andamento, concluída ou cancelada retorna `409 Conflict`.
- **Conclusão de Sessão e Apuração de Duração:**
  - Somente sessões com situação `EmAndamento` e com `inicioRealEm` registrado podem ser concluídas (`POST /api/sessoes-estudo/{id}/concluir`). O endpoint retorna `409 Conflict` se a sessão estiver planejada, já concluída ou cancelada.
  - A duração real em minutos é calculada pela diferença inteira arredondada para baixo entre o término e o início: `Math.Max(0, (int)Math.Floor((fim - inicio).TotalMinutes))`.
- **Cancelamento e Preservação de Tempo Parcial:**
  - Sessões `Planejada` ou `EmAndamento` podem ser canceladas (`POST /api/sessoes-estudo/{id}/cancelar`). Tentar cancelar uma sessão já concluída ou cancelada retorna `409 Conflict`.
  - Se a sessão cancelada estava `EmAndamento`, a API calcula e persiste o tempo decorrido até o instante do cancelamento em `duracaoRealMinutos`. Se estava `Planejada`, a duração real permanece `null`.
- **Preservação de Histórico e Bloqueio de Exclusão:**
  - O endpoint `DELETE /api/sessoes-estudo/{id}` só permite excluir sessões com situação `Planejada`.
  - Sessões que já foram iniciadas (`EmAndamento`), concluídas ou canceladas não podem ser excluídas fisicamente, retornando `409 Conflict` (`"Somente sessões planejadas podem ser excluídas. Registros de sessões iniciadas devem ser preservados."`).
- **Estrutura no Banco de Dados (Migration `20261016233244_AdicionarSessoesEstudo`):**
  - Tabela `SessoesEstudo`.
  - Check constraints: `CK_SessoesEstudo_DuracaoPlanejadaPositiva` (`"DuracaoPlanejadaMinutos" > 0`), `CK_SessoesEstudo_DuracaoRealNaoNegativa` (`"DuracaoRealMinutos" IS NULL OR "DuracaoRealMinutos" >= 0`) e `CK_SessoesEstudo_VinculoUnico` (`"DemandaAcademicaId" IS NULL OR "TarefaDemandaId" IS NULL`).
  - Índices: `IX_SessoesEstudo_DataPlanejada_HoraInicioPlanejada` (composto), `IX_SessoesEstudo_DemandaAcademicaId` e `IX_SessoesEstudo_TarefaDemandaId`.

### Exemplos

#### Criar Sessão de Estudo Vinculada a uma Demanda (`POST /api/sessoes-estudo`)

**Requisição:**
```json
{
  "titulo": "Revisar normalização de bancos de dados",
  "dataPlanejada": "2026-11-10",
  "horaInicioPlanejada": "14:00",
  "duracaoPlanejadaMinutos": 60,
  "demandaAcademicaId": 1,
  "tarefaDemandaId": null,
  "observacoes": "Revisar as três primeiras formas normais (1FN, 2FN, 3FN)"
}
```

**Resposta (`201 Created`):**
```json
{
  "id": 1,
  "titulo": "Revisar normalização de bancos de dados",
  "dataPlanejada": "2026-11-10",
  "horaInicioPlanejada": "14:00:00",
  "duracaoPlanejadaMinutos": 60,
  "duracaoRealMinutos": null,
  "situacao": 0,
  "demandaAcademicaId": 1,
  "tarefaDemandaId": null,
  "observacoes": "Revisar as três primeiras formas normais (1FN, 2FN, 3FN)",
  "criadoEm": "2026-10-16T23:30:00Z",
  "inicioRealEm": null,
  "concluidaEm": null,
  "canceladaEm": null
}
```

#### Iniciar Sessão de Estudo (`POST /api/sessoes-estudo/1/iniciar`)

**Resposta (`200 OK`):**
```json
{
  "id": 1,
  "titulo": "Revisar normalização de bancos de dados",
  "dataPlanejada": "2026-11-10",
  "horaInicioPlanejada": "14:00:00",
  "duracaoPlanejadaMinutos": 60,
  "duracaoRealMinutos": null,
  "situacao": 1,
  "demandaAcademicaId": 1,
  "tarefaDemandaId": null,
  "observacoes": "Revisar as três primeiras formas normais (1FN, 2FN, 3FN)",
  "criadoEm": "2026-10-16T23:30:00Z",
  "inicioRealEm": "2026-11-10T14:02:15Z",
  "concluidaEm": null,
  "canceladaEm": null
}
```

#### Concluir Sessão de Estudo (`POST /api/sessoes-estudo/1/concluir`)

**Resposta (`200 OK`):**
```json
{
  "id": 1,
  "titulo": "Revisar normalização de bancos de dados",
  "dataPlanejada": "2026-11-10",
  "horaInicioPlanejada": "14:00:00",
  "duracaoPlanejadaMinutos": 60,
  "duracaoRealMinutos": 58,
  "situacao": 2,
  "demandaAcademicaId": 1,
  "tarefaDemandaId": null,
  "observacoes": "Revisar as três primeiras formas normais (1FN, 2FN, 3FN)",
  "criadoEm": "2026-10-16T23:30:00Z",
  "inicioRealEm": "2026-11-10T14:02:15Z",
  "concluidaEm": "2026-11-10T15:00:45Z",
  "canceladaEm": null
}
```

#### Cancelar Sessão de Estudo (`POST /api/sessoes-estudo/1/cancelar`)

**Resposta (`200 OK`):**
```json
{
  "id": 1,
  "titulo": "Revisar normalização de bancos de dados",
  "dataPlanejada": "2026-11-10",
  "horaInicioPlanejada": "14:00:00",
  "duracaoPlanejadaMinutos": 60,
  "duracaoRealMinutos": 25,
  "situacao": 3,
  "demandaAcademicaId": 1,
  "tarefaDemandaId": null,
  "observacoes": "Revisar as três primeiras formas normais (1FN, 2FN, 3FN)",
  "criadoEm": "2026-10-16T23:30:00Z",
  "inicioRealEm": "2026-11-10T14:02:15Z",
  "concluidaEm": null,
  "canceladaEm": "2026-11-10T14:27:15Z"
}
```

### Códigos de Retorno
- `200 OK`: Consulta, atualização, início, conclusão ou cancelamento bem-sucedido.
- `201 Created`: Sessão cadastrada com sucesso (inclui cabeçalho `Location`).
- `204 NoContent`: Sessão planejada excluída com sucesso.
- `400 Bad Request`: Dados inválidos (título com menos de 2 caracteres, duração fora da faixa 1-1440, preenchimento simultâneo de demanda e tarefa, ou vínculo referenciando registro inexistente).
- `404 NotFound`: Sessão de estudo não encontrada pelo `id`.
- `409 Conflict`: Violação de ciclo de vida (tentativa de editar ou excluir sessão que não está `Planejada`, tentativa de iniciar sessão não `Planejada`, tentativa de concluir sessão que não está `EmAndamento`, ou cancelamento de sessão já finalizada).

---

## 4. Disponibilidades de Estudo

Representa janelas de tempo livre disponíveis para dedicação aos estudos em datas específicas. Permite registrar a data e o intervalo de horários (início e término) em que o estudante pode estudar, servindo de base para o planejamento da rotina acadêmica. A listagem só retorna disponibilidades do usuário autenticado, e a prevenção de sobreposição também é por usuário: intervalo igual ao de outro proprietário não bloqueia o cadastro.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/disponibilidades-estudo` | Listar disponibilidades de estudo com suporte a filtro opcional por intervalo de datas (`dataDe` e `dataAte`), ordenadas cronologicamente por `Data`, `HoraInicio` e `Id`. |
| `POST` | `/api/disponibilidades-estudo` | Cadastrar um novo intervalo de disponibilidade de estudo para uma data específica. |

> **Nota de integridade:** A API não disponibiliza endpoints para atualização (`PUT`) ou exclusão física (`DELETE`) de disponibilidades, nem consulta por identificador individual (`GET /{id}`). Além disso, não há suporte a recorrência automática de horários nem relacionamento ou chave estrangeira com outras entidades nesta versão.

### Parâmetros de Consulta (`GET /api/disponibilidades-estudo`)

| Parâmetro | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `dataDe` | `DateOnly` | Não | Limite inicial do período no formato `yyyy-MM-dd`. Filtra disponibilidades com data maior ou igual (`>=`). |
| `dataAte` | `DateOnly` | Não | Limite final do período no formato `yyyy-MM-dd`. Filtra disponibilidades com data menor ou igual (`<=`). |

### Campos do DTO

#### Criação (`CriarDisponibilidadeEstudoRequest`)

| Campo | Tipo | Obrigatório | Restrições e Validações |
|---|---|---|---|
| `data` | `DateOnly?` | Sim | Data da disponibilidade no formato `yyyy-MM-dd`. Campo obrigatório. |
| `horaInicio` | `TimeOnly?` | Sim | Horário de início no formato `HH:mm` ou `HH:mm:ss`. Campo obrigatório. |
| `horaFim` | `TimeOnly?` | Sim | Horário de término no formato `HH:mm` ou `HH:mm:ss`. Campo obrigatório. Deve ser estritamente posterior ao horário de início. |

#### Resposta (`DisponibilidadeEstudoResponse`)

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | `int` | Identificador único da disponibilidade de estudo gerado pelo banco. |
| `data` | `DateOnly` | Data do intervalo disponível (`yyyy-MM-dd`). |
| `horaInicio` | `TimeOnly` | Horário inicial da disponibilidade (`HH:mm:ss`). |
| `horaFim` | `TimeOnly` | Horário final da disponibilidade (`HH:mm:ss`). |
| `criadoEm` | `DateTime` | Carimbo temporal UTC de registro da disponibilidade (`ISO 8601`). |

### Regras de Negócio e Validações

#### Validações no Nível da Aplicação (API)
- **Campos Obrigatórios:** A requisição de cadastro deve conter `data`, `horaInicio` e `horaFim`. Valores ausentes ou nulos resultam em `400 Bad Request`.
- **Ordem dos Horários (`HoraFim > HoraInicio`):** A validação do DTO (`IValidatableObject`) exige que `HoraFim` seja estritamente posterior a `HoraInicio`. Se o horário final for igual ou anterior ao inicial, a requisição é rejeitada com `400 Bad Request` e a mensagem de validação *"O horário final deve ser posterior ao horário inicial."*.
- **Período de Filtro Inválido:** Ao consultar disponibilidades com `dataDe` e `dataAte`, a data inicial não pode ser posterior à data final (`dataDe > dataAte`). Caso ocorra, a API retorna `400 Bad Request` contendo objeto `ProblemDetails` (`title: "Período inválido."`, `detail: "A data inicial deve ser anterior ou igual à data final."`).
- **Prevenção de Sobreposição:** Antes da inserção, a API verifica se já existe no banco outra disponibilidade na mesma data com intervalo sobreposto (`item.Data == data && item.HoraInicio < horaFim && item.HoraFim > horaInicio`). Havendo conflito, retorna `409 Conflict` com `ProblemDetails` (`title: "Disponibilidade sobreposta."`, `detail: "Já existe uma disponibilidade que se sobrepõe ao intervalo informado."`).
  - *Nota:* Intervalos consecutivos (onde o horário de término de um coincide com o início do outro, como 09:00–10:00 e 10:00–11:00) **não** caracterizam sobreposição e são permitidos.
- **Ordenação Determinística:** A consulta sempre retorna os registros ordenados sequencialmente por:
  1. `Data` ascendente;
  2. `HoraInicio` ascendente;
  3. `Id` ascendente (desempate estável).

#### Restrições Garantidas pelo Banco de Dados (PostgreSQL / EF Core)
- **Check Constraint:** A tabela possui a restrição `CK_DisponibilidadesEstudo_HoraFimPosteriorInicio` com a expressão `"HoraFim" > "HoraInicio"`, garantindo a integridade relacional diretamente na base de dados.
- **Índice Composto:** Índice `IX_DisponibilidadesEstudo_Data_HoraInicio` nas colunas `("Data", "HoraInicio")`, otimizando a filtragem por data e a ordenação cronológica.
- **Independência Relacional:** A entidade é totalmente desvinculada de demandas, tarefas ou concursos (sem chaves estrangeiras ou constraints de exclusão em cascata).

### Exemplos

#### Criar Disponibilidade de Estudo (`POST /api/disponibilidades-estudo`)

**Requisição:**
```json
{
  "data": "2026-11-10",
  "horaInicio": "09:00:00",
  "horaFim": "11:00:00"
}
```

**Resposta (`201 Created`):**
```json
{
  "id": 1,
  "data": "2026-11-10",
  "horaInicio": "09:00:00",
  "horaFim": "11:00:00",
  "criadoEm": "2026-10-17T11:59:00Z"
}
```

#### Listar Disponibilidades por Período (`GET /api/disponibilidades-estudo?dataDe=2026-11-10&dataAte=2026-11-15`)

**Resposta (`200 OK`):**
```json
[
  {
    "id": 1,
    "data": "2026-11-10",
    "horaInicio": "09:00:00",
    "horaFim": "11:00:00",
    "criadoEm": "2026-10-17T11:59:00Z"
  },
  {
    "id": 2,
    "data": "2026-11-12",
    "horaInicio": "14:00:00",
    "horaFim": "16:30:00",
    "criadoEm": "2026-10-17T12:00:00Z"
  },
  {
    "id": 3,
    "data": "2026-11-15",
    "horaInicio": "08:00:00",
    "horaFim": "10:00:00",
    "criadoEm": "2026-10-17T12:05:00Z"
  }
]
```

### Códigos de Retorno
- `200 OK`: Listagem consultada com sucesso (retorna lista vazia `[]` se nenhum registro atender aos filtros).
- `201 Created`: Disponibilidade cadastrada com sucesso.
- `400 Bad Request`: Dados inválidos (campos obrigatórios ausentes, `horaFim` menor ou igual a `horaInicio`, ou `dataDe` posterior a `dataAte`).
- `409 Conflict`: Sobreposição de horário detectada para a mesma data com uma disponibilidade já existente.

---

## 5. Concursos Públicos

Gerenciamento de editais de concursos públicos para estruturação de estudos. Permite cadastrar concursos manualmente e consultar a proveniência dos registros importados de fontes externas.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/concursos` | Listar todos os concursos cadastrados, ordenados por nome, incluindo suas referências de proveniência persistidas. |
| `GET` | `/api/concursos/{id}` | Obter os dados de um concurso e suas referências de proveniência. |
| `POST` | `/api/concursos` | Cadastrar manualmente um novo concurso. |
| `PUT` | `/api/concursos/{id}` | Atualizar os dados internos de um concurso, preservando suas referências de proveniência. |
| `DELETE` | `/api/concursos/{id}` | Excluir um concurso e, em cascata, suas disciplinas e tópicos vinculados. |
| `GET` | `/api/concursos/descobertas` | Consultar e filtrar descobertas disponíveis no catálogo externo, sem criar registros internos. |
| `POST` | `/api/concursos/descobertas/{identificadorExterno}/importar` | Importar explicitamente uma descoberta após revisão dos campos pelo usuário. |

### Campos utilizados no cadastro

- `nome` (`string`, obrigatório, até 150 caracteres)
- `orgao` (`string`, obrigatório, até 150 caracteres)
- `banca` (`string`, opcional, até 100 caracteres)
- `numeroEdital` (`string`, opcional, até 50 caracteres)
- `dataPublicacao` (`DateOnly`, opcional, formato `yyyy-MM-dd`)
- `dataProva` (`DateOnly`, opcional, formato `yyyy-MM-dd`)

Na criação (`POST /api/concursos`), `nome` e `orgao` são obrigatórios e limitados a 150 caracteres. Na atualização (`PUT`) e na importação de descobertas externas, ambos são obrigatórios e devem ter de 2 a 150 caracteres. Os limites dos campos opcionais são os mesmos nos três contratos.

### Proveniência (`origensExternas`)

O contrato de resposta `ConcursoResponse` inclui a propriedade `origensExternas`, uma lista de referências de proveniência associadas ao concurso.

Cada item representa uma origem externa persistida em `ConcursoOrigemExterna` e contém:

| Campo | Tipo | Descrição |
|---|---|---|
| `codigoFonte` | `string` | Código estável do fornecedor, por exemplo, `vagalix`. |
| `identificadorExterno` | `string` | Identificador do registro no catálogo externo. |
| `nomeFonte` | `string` | Nome da fonte dos dados. |
| `urlFonte` | `string` ou `null` | Endereço da página de dados abertos da fonte. |
| `urlOrigem` | `string` ou `null` | Endereço do registro na fonte externa. |
| `urlEditalOuPaginaOficial` | `string` ou `null` | Endereço do edital ou da página oficial do concurso. |
| `licenca` | `string` | Identificação da licença declarada para os dados utilizados. |
| `urlLicenca` | `string` ou `null` | Endereço da licença. |
| `atribuicao` | `string` | Texto de atribuição da fonte. |
| `dataReferenciaCatalogo` | `DateOnly` ou `null` | Data de referência do catálogo, no formato `yyyy-MM-dd`. |
| `catalogoAtualizadoEm` | `DateTimeOffset` ou `null` | Instante de atualização informado pelo catálogo, em formato ISO 8601. |
| `importadoEmUtc` | `DateTimeOffset` | Instante em que a referência foi importada, em formato ISO 8601 UTC. |

### Comportamento da proveniência

- **Listagem e detalhe:** `GET /api/concursos` e `GET /api/concursos/{id}` retornam as referências de proveniência já persistidas no banco local. Essas consultas não realizam novas requisições ao fornecedor externo.
- **Cadastro manual:** `POST /api/concursos` retorna `origensExternas` como uma lista vazia.
- **Atualização:** `PUT /api/concursos/{id}` altera somente os dados internos do concurso e preserva as referências de proveniência existentes.
- **Importação:** `POST /api/concursos/descobertas/{identificadorExterno}/importar` retorna o concurso criado com a referência de proveniência registrada em `origensExternas`.

Concursos cadastrados manualmente continuam independentes de qualquer fornecedor externo. A ausência de proveniência é representada por uma lista vazia, e não por `null`.

- **Isolamento por proprietário:** concursos, disciplinas e tópicos são visíveis e operáveis apenas pelo dono; as listas só contêm registros do usuário autenticado (a projeção de origens externas herda o filtro do concurso) e registro de outro dono responde o mesmo `404` de inexistente nos três níveis. Tópico pai de outro dono responde o mesmo `400` genérico de pai inválido.

### Exemplo de Criação (`POST /api/concursos`)

**Requisição:**
```json
{
  "nome": "Auditor Fiscal da Receita Federal",
  "orgao": "Receita Federal do Brasil",
  "banca": "FGV",
  "numeroEdital": "01/2026",
  "dataPublicacao": "2026-06-01",
  "dataProva": "2026-12-15"
}
```

**Resposta (`201 Created`):**
```json
{
  "id": 1,
  "nome": "Auditor Fiscal da Receita Federal",
  "orgao": "Receita Federal do Brasil",
  "banca": "FGV",
  "numeroEdital": "01/2026",
  "dataPublicacao": "2026-06-01",
  "dataProva": "2026-12-15",
  "criadoEm": "2026-10-14T18:00:00Z",
  "origensExternas": []
}
```

### Exemplo de Proveniência após Importação

Quando um concurso é importado, a resposta `201 Created` inclui a referência externa registrada. Exemplo ilustrativo:

```json
{
  "id": 2,
  "nome": "Concurso Importado",
  "orgao": "Órgão de Teste",
  "banca": "FGV",
  "numeroEdital": "001/2026",
  "dataPublicacao": null,
  "dataProva": "2027-01-10",
  "criadoEm": "2026-12-10T12:30:00Z",
  "origensExternas": [
    {
      "codigoFonte": "vagalix",
      "identificadorExterno": "concurso-importar-teste",
      "nomeFonte": "Vagalix",
      "urlFonte": "https://www.vagalix.com.br/dados/",
      "urlOrigem": "https://www.vagalix.com.br/concursos/concurso-importar-teste",
      "urlEditalOuPaginaOficial": "https://www.vagalix.com.br/editais/concurso-teste.pdf",
      "licenca": "CC BY 4.0",
      "urlLicenca": "https://creativecommons.org/licenses/by/4.0/",
      "atribuicao": "Fonte: Vagalix, dados abertos sob licença CC BY 4.0",
      "dataReferenciaCatalogo": "2026-12-10",
      "catalogoAtualizadoEm": "2026-12-10T12:00:00Z",
      "importadoEmUtc": "2026-12-10T12:30:00Z"
    }
  ]
}
```

### Códigos de Retorno

- `200 OK`: Consulta ou atualização realizada com sucesso.
- `201 Created`: Concurso cadastrado manualmente ou importação concluída.
- `204 No Content`: Concurso excluído com sucesso.
- `400 Bad Request`: Dados obrigatórios ausentes, validação dos campos ou parâmetros inválidos.
- `404 Not Found`: Concurso não encontrado pelo `id` ou descoberta externa ausente no catálogo consultado.
- `409 Conflict`: Tentativa de importar uma referência externa já vinculada a um concurso.
- `503 Service Unavailable`: Fonte externa indisponível durante a consulta ou importação.

---

## 6. Disciplinas do Edital

Gerenciamento das matérias e disciplinas vinculadas a um concurso público.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/concursos/{concursoId}/disciplinas` | Listar disciplinas do concurso, ordenadas por `Ordem` e `Nome`. |
| `GET` | `/api/concursos/{concursoId}/disciplinas/{id}` | Obter uma disciplina específica do concurso. |
| `POST` | `/api/concursos/{concursoId}/disciplinas` | Cadastrar uma nova disciplina vinculada ao concurso. |
| `PUT` | `/api/concursos/{concursoId}/disciplinas/{id}` | Atualizar nome e ordem da disciplina. |
| `DELETE` | `/api/concursos/{concursoId}/disciplinas/{id}` | Excluir a disciplina e seus tópicos associados. |

### Campos do DTO

- `nome` (`string`, obrigatório, 2 a 120 caracteres)
- `ordem` (`int`, obrigatório, posição numérica na grade de disciplinas)

### Códigos de Retorno
- `200 OK`: Sucesso na consulta ou atualização.
- `201 Created`: Disciplina criada com sucesso.
- `204 NoContent`: Disciplina excluída com sucesso.
- `400 Bad Request`: Nome inválido ou ausente.
- `404 NotFound`: Concurso pai ou disciplina não encontrados.

---

## 7. Tópicos e Subtópicos do Edital

Permite estruturar a árvore de conteúdos programáticos de uma disciplina, suportando tópicos principais e subtópicos aninhados.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/concursos/{concursoId}/disciplinas/{disciplinaId}/topicos` | Listar tópicos da disciplina, ordenados por `TopicoPaiId`, `Ordem` e `Descricao`. |
| `GET` | `/api/concursos/{concursoId}/disciplinas/{disciplinaId}/topicos/{id}` | Obter um tópico específico pelo identificador. |
| `POST` | `/api/concursos/{concursoId}/disciplinas/{disciplinaId}/topicos` | Cadastrar um novo tópico ou subtópico. |
| `PUT` | `/api/concursos/{concursoId}/disciplinas/{disciplinaId}/topicos/{id}` | Atualizar descrição, ordem, tópico pai ou status de estudo. |
| `DELETE` | `/api/concursos/{concursoId}/disciplinas/{disciplinaId}/topicos/{id}` | Excluir o tópico (exclusão em cascata de subtópicos). |

### Regras de Negócio e Validações
- **Prevenção de Ciclos:** Ao definir ou atualizar `topicoPaiId`, a API valida toda a cadeia ancestral para impedir referências circulares (um tópico não pode ser ancestral de si mesmo). Caso forme um ciclo, retorna `400 Bad Request`.
- **Mesma Disciplina:** O `topicoPaiId` deve pertencer obrigatoriamente à mesma disciplina do tópico filho.
- **Valores do Enum `Status`:**
  - `Pendente` (padrão)
  - `Estudando`
  - `Estudado`
  - `Revisar`

### Exemplo de Criação (`POST /api/concursos/1/disciplinas/2/topicos`)

**Requisição:**
```json
{
  "descricao": "Controle de Constitucionalidade",
  "ordem": 1,
  "topicoPaiId": null,
  "status": "Pendente"
}
```

**Resposta (`201 Created`):**
```json
{
  "id": 10,
  "disciplinaEditalId": 2,
  "topicoPaiId": null,
  "descricao": "Controle de Constitucionalidade",
  "ordem": 1,
  "status": "Pendente"
}
```

### Códigos de Retorno
- `200 OK`: Sucesso na consulta ou alteração.
- `201 Created`: Tópico cadastrado com sucesso.
- `204 NoContent`: Tópico excluído com sucesso.
- `400 Bad Request`: Formação de ciclos na árvore, tópico pai em disciplina diferente ou descrição menor que 2 caracteres.
- `404 NotFound`: Concurso, disciplina ou tópico não encontrado.

---

## 8. Cadernos de Estudo

Gerenciamento de cadernos temáticos para registro de anotações e consolidação de estudos.

Cadernos, seções e anotações são isolados por proprietário: as listas só
contêm registros do usuário autenticado e registro de outro dono responde
o mesmo `404` de inexistente nos três níveis.

### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/cadernos` | Listar os cadernos de estudo do usuário autenticado, ordenados por título. |
| `GET` | `/api/cadernos/{id}` | Obter detalhes de um caderno de estudo. |
| `POST` | `/api/cadernos` | Cadastrar um novo caderno. |
| `PUT` | `/api/cadernos/{id}` | Atualizar título e descrição de um caderno. |
| `DELETE` | `/api/cadernos/{id}` | Excluir um caderno de estudo, removendo em cascata suas seções e anotações. |

### Campos do DTO

- `titulo` (`string`, obrigatório, 2 a 150 caracteres)
- `descricao` (`string`, opcional, até 1000 caracteres)

### Exemplo de Criação (`POST /api/cadernos`)

**Requisição:**
```json
{
  "titulo": "Direito Administrativo - Atos e Poderes",
  "descricao": "Resumos e jurisprudência dos tribunais superiores"
}
```

**Resposta (`201 Created`):**
```json
{
  "id": 1,
  "titulo": "Direito Administrativo - Atos e Poderes",
  "descricao": "Resumos e jurisprudência dos tribunais superiores",
  "criadoEm": "2026-10-14T21:50:00Z"
}
```

### Códigos de Retorno
- `200 OK`: Consulta ou atualização bem-sucedida.
- `201 Created`: Caderno criado com sucesso.
- `204 NoContent`: Caderno excluído com sucesso.
- `400 Bad Request`: Título ausente ou fora dos limites de caracteres.
- `404 NotFound`: Caderno não encontrado pelo `id`.

### Seções do caderno

Cada caderno possui seções próprias. A exclusão de uma seção remove em
cascata todas as suas anotações.

#### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/cadernos/{cadernoId}/secoes` | Listar as seções do caderno, ordenadas por título crescente e `id` crescente como desempate. |
| `GET` | `/api/cadernos/{cadernoId}/secoes/{secaoId}` | Obter uma seção do caderno. |
| `POST` | `/api/cadernos/{cadernoId}/secoes` | Criar uma seção no caderno. |
| `PUT` | `/api/cadernos/{cadernoId}/secoes/{secaoId}` | Atualizar o título da seção. |
| `DELETE` | `/api/cadernos/{cadernoId}/secoes/{secaoId}` | Excluir a seção e, em cascata, suas anotações. |

#### Campos do DTO

Criação e atualização (`CriarSecaoCadernoRequest` /
`AtualizarSecaoCadernoRequest`):

- `titulo` (`string`, obrigatório, 2 a 150 caracteres após remover os
  espaços das extremidades; título composto apenas por espaços é inválido;
  títulos duplicados são permitidos). Os limites contam caracteres
  Unicode (code points): um emoji fora do BMP vale 1 caractere. O
  caractere nulo (`\u0000`) é inválido.

Resposta (`SecaoCadernoResponse`):

- `id` (`int`)
- `cadernoId` (`int`)
- `titulo` (`string`)
- `criadoEm` (`DateTime`, UTC)
- `atualizadoEm` (`DateTime`, UTC; igual a `criadoEm` na criação e
  atualizado a cada edição confirmada)
- `quantidadeAnotacoes` (`int`, calculado pela API)

#### Exemplo de Criação (`POST /api/cadernos/1/secoes`)

**Requisição:**
```json
{
  "titulo": "Banco de Dados"
}
```

**Resposta (`201 Created`, com `Location: /api/cadernos/1/secoes/1`):**
```json
{
  "id": 1,
  "cadernoId": 1,
  "titulo": "Banco de Dados",
  "criadoEm": "2026-12-13T15:00:00Z",
  "atualizadoEm": "2026-12-13T15:00:00Z",
  "quantidadeAnotacoes": 0
}
```

#### Códigos de Retorno

- `200 OK`: Consulta ou atualização bem-sucedida.
- `201 Created`: Seção criada com sucesso.
- `204 NoContent`: Seção excluída com sucesso.
- `400 Bad Request`: Título ausente ou fora dos limites de caracteres.
- `404 NotFound`: Caderno inexistente, seção inexistente ou seção
  pertencente a outro caderno (inclui exclusão concorrente do caderno
  ou da seção durante a operação).

### Anotações da seção

Cada seção possui anotações com conteúdo em Markdown. O conteúdo é
armazenado exatamente como enviado, sem remoção de espaços das
extremidades, preservando quebras de linha e formatação.

#### Rotas

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes` | Listar resumos das anotações da seção, ordenados por `atualizadoEm` decrescente e `id` decrescente como desempate, sem o conteúdo. |
| `GET` | `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes/{anotacaoId}` | Obter uma anotação completa, com o Markdown. |
| `POST` | `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes` | Criar uma anotação na seção. |
| `PUT` | `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes/{anotacaoId}` | Atualizar título e conteúdo da anotação. |
| `DELETE` | `/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes/{anotacaoId}` | Excluir a anotação. |

#### Campos do DTO

Criação e atualização (`CriarAnotacaoCadernoRequest` /
`AtualizarAnotacaoCadernoRequest`):

- `titulo` (`string`, obrigatório, 2 a 150 caracteres após remover os
  espaços das extremidades; títulos duplicados são permitidos)
- `conteudoMarkdown` (`string`, obrigatório, 1 a 50000 caracteres, não
  pode ser vazio nem composto apenas por espaços; o formato enviado é
  preservado)

Os limites contam caracteres Unicode (code points): um emoji fora do
BMP vale 1 caractere, tanto no título quanto no conteúdo. O caractere
nulo (`\u0000`) é inválido no título e no conteúdo.

Resposta resumida da listagem (`AnotacaoCadernoResumoResponse`):
`id`, `cadernoId`, `secaoCadernoId`, `titulo`, `criadoEm` e
`atualizadoEm` — sem `conteudoMarkdown`.

Resposta completa (`AnotacaoCadernoResponse`): os campos do resumo mais
`conteudoMarkdown`. `atualizadoEm` é igual a `criadoEm` na criação e é
atualizado a cada edição confirmada. As datas são UTC.

#### Exemplo de Criação (`POST /api/cadernos/1/secoes/1/anotacoes`)

**Requisição:**
```json
{
  "titulo": "Normalização de dados",
  "conteudoMarkdown": "# Normalização\n\nA normalização organiza os dados..."
}
```

**Resposta (`201 Created`, com `Location: /api/cadernos/1/secoes/1/anotacoes/1`):**
```json
{
  "id": 1,
  "cadernoId": 1,
  "secaoCadernoId": 1,
  "titulo": "Normalização de dados",
  "conteudoMarkdown": "# Normalização\n\nA normalização organiza os dados...",
  "criadoEm": "2026-12-13T15:00:00Z",
  "atualizadoEm": "2026-12-13T15:00:00Z"
}
```

#### Códigos de Retorno

- `200 OK`: Consulta ou atualização bem-sucedida.
- `201 Created`: Anotação criada com sucesso.
- `204 NoContent`: Anotação excluída com sucesso.
- `400 Bad Request`: Título ou conteúdo ausente ou fora dos limites.
- `404 NotFound`: Caderno ou seção inexistente, seção pertencente a outro
  caderno, anotação inexistente ou anotação pertencente a outra seção
  (inclui exclusão concorrente de qualquer nível da cadeia durante a
  operação).

---

## 9. Planejamento Semanal

A prévia semanal calcula uma proposta com as demandas e tarefas ativas, as disponibilidades cadastradas e as sessões que já reservam horário, sempre apenas os dados do usuário autenticado: atividade, disponibilidade ou sessão de outro proprietário não influencia alocações, motivos nem a validade da proposta. A operação é somente de leitura: nenhuma sessão ou outra entidade é criada, atualizada ou excluída.

### Rota

| Método | Caminho | Finalidade |
|---|---|---|
| `GET` | `/api/planejamento-semanal/previa?inicioSemana=yyyy-MM-dd` | Calcular uma prévia determinística para a semana informada. |

### Parâmetro de Consulta

| Parâmetro | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `inicioSemana` | `DateOnly` | Sim | Data no formato estrito `yyyy-MM-dd`; deve ser uma segunda-feira. |

O instante de referência não é aceito pelo cliente. O controller obtém `TimeProvider.GetUtcNow()` no servidor e o resultado devolve esse valor em `agora`. O planejador converte o instante para o fuso configurado (`America/Sao_Paulo` por padrão) para determinar a data local e não propor horários já passados. Portanto, duas chamadas em instantes diferentes podem produzir resultados diferentes.

### Regras de cálculo

- Demandas `Pendente` ou `EmAndamento` são elegíveis. Demandas com tarefas são representadas apenas por tarefas ativas; uma demanda sem tarefas é representada por ela própria.
- Tarefas e demandas sem esforço estimado aparecem como não alocadas com `EstimativaAusente`. Valores zero ou negativos em dados legados aparecem com `EstimativaInvalida`; novos payloads aceitam somente valores maiores que zero.
- Disponibilidades são limitadas aos sete dias da semana informada, de segunda-feira inclusiva até a segunda-feira seguinte exclusiva. Intervalos consecutivos ou sobrepostos são unidos.
- Sessões `Planejada` e `EmAndamento` descontam seus horários. Sessões `Concluida` e `Cancelada` não bloqueiam a prévia.
- Uma atividade que já possui sessão ativa vinculada não é proposta novamente.
- Cada atividade é colocada inteira no primeiro intervalo contínuo cronológico que comporte sua duração. O resultado não divide atividades entre intervalos.

### Resposta (`200 OK`)

```json
{
  "inicioSemana": "2026-10-19",
  "agora": "2026-10-19T11:00:00+00:00",
  "propostaId": "hmac-sha256:<assinatura-hexadecimal-de-64-caracteres>",
  "alocacoes": [
    {
      "demandaAcademicaId": 1,
      "tarefaDemandaId": null,
      "titulo": "Preparar prova",
      "dataPlanejada": "2026-10-19",
      "horaInicio": "09:00:00",
      "duracaoPlanejadaMinutos": 60
    }
  ],
  "naoAlocadas": [
    {
      "demandaAcademicaId": null,
      "tarefaDemandaId": 2,
      "titulo": "Revisar bibliografia",
      "motivo": 0,
      "descricao": "A atividade não possui estimativa de duração."
    }
  ]
}
```

`demandaAcademicaId` é preenchido para atividades que representam demandas sem tarefas; `tarefaDemandaId` é preenchido para atividades que representam tarefas. O enum `motivo` é serializado numericamente pelo contrato atual: `0` `EstimativaAusente`, `1` `EstimativaInvalida`, `2` `SemDisponibilidadeNaSemana`, `3` `DuracaoMaiorQueQualquerDisponibilidade`, `4` `HorarioOcupadoPorSessaoExistente` e `5` `CapacidadeConsumidaPorAtividadesPrioritarias`.

### Motivos de não alocação

O motivo diferencia ausência de estimativa, estimativa inválida, ausência de disponibilidade, intervalos menores que a atividade, horários ocupados por sessões existentes e capacidade consumida por atividades priorizadas anteriormente. Toda atividade elegível aparece exatamente uma vez em `alocacoes` ou `naoAlocadas`; nenhuma confirmação de sessão é feita por este endpoint.

### Códigos de Retorno

- `200 OK`: prévia calculada com alocações e itens não alocados.
- `400 Bad Request`: `inicioSemana` ausente, malformado, diferente de segunda-feira ou uma semana que ultrapasse o último dia representável.

### Confirmação da proposta

| Método | Caminho | Finalidade |
|---|---|---|
| `POST` | `/api/planejamento-semanal/confirmar` | Revalidar e persistir uma proposta de planejamento semanal. |

O corpo da requisição usa os campos de `ConfirmarPlanejamentoSemanalRequest`:

```json
{
  "inicioSemana": "2026-10-19",
  "agora": "2026-10-19T11:00:00+00:00",
  "propostaId": "hmac-sha256:<assinatura-hexadecimal-de-64-caracteres>",
  "alocacoes": [
    {
      "demandaAcademicaId": 1,
      "tarefaDemandaId": null,
      "titulo": "Preparar prova",
      "dataPlanejada": "2026-10-19",
      "horaInicio": "12:00:00",
      "duracaoPlanejadaMinutos": 60
    }
  ]
}
```

O servidor recarrega os dados de origem do usuário autenticado, recalcula o fingerprint e valida a assinatura HMAC-SHA256 da proposta, que é vinculada ao usuário que recebeu a prévia: confirmar proposta de outro usuário (mesmo vazia) responde o mesmo `409` de proposta desatualizada, sem criar sessões. Uma prévia emitida antes de uma atualização do formato da assinatura também deixa de validar e exige nova prévia. Também compara todos os campos das alocações recebidas com as alocações recalculadas. Alocações nulas, adulteradas ou cujo início já não esteja no futuro são rejeitadas. A confirmação persiste exclusivamente as alocações recalculadas e validadas, criando uma `SessaoEstudo` em situação `Planejada` para cada item.

Uma prévia não persiste sessões. A confirmação válida persiste todas as sessões em uma transação serializável. A resposta retorna as sessões efetivamente criadas:

```json
{
  "inicioSemana": "2026-10-19",
  "agora": "2026-10-19T11:00:00+00:00",
  "sessoesCriadas": [
    {
      "id": 1,
      "titulo": "Preparar prova",
      "dataPlanejada": "2026-10-19",
      "horaInicioPlanejada": "12:00:00",
      "duracaoPlanejadaMinutos": 60,
      "duracaoRealMinutos": null,
      "situacao": 0,
      "demandaAcademicaId": 1,
      "tarefaDemandaId": null,
      "observacoes": null,
      "criadoEm": "2026-10-19T14:00:00Z",
      "inicioRealEm": null,
      "concluidaEm": null,
      "canceladaEm": null
    }
  ]
}
```

### Códigos de Retorno

- `200 OK`: proposta validada e sessões criadas.
- `400 Bad Request`: campos obrigatórios ausentes ou inválidos, incluindo alocações nulas.
- `409 Conflict`: identificador ou fingerprint inválido, proposta adulterada ou desatualizada, alocação que deixou de estar no futuro, violação da constraint de sobreposição `23P01` ou conflito de serialização `40001`.

---

## 10. Endpoints de Desenvolvimento e Suporte

Endpoints utilitários disponíveis no pipeline da aplicação:

Todos os endpoints desta tabela exigem autenticação pela política fallback,
exceto os health checks, que não estão listados aqui.

| Método | Caminho | Ambiente | Finalidade |
|---|---|---|---|
| `GET` | `/_dev/database-check` | `Development` (autenticado) | Verifica a conectividade com o banco PostgreSQL. Retorna `200 OK` (`{"status":"ok","database":"connected"}`) ou `503 Service Unavailable`. |
| `GET` | `/openapi/v1.json` | `Development` (autenticado) | Especificação OpenAPI 3.0 gerada dinamicamente pelo ASP.NET Core. |
| `GET` | `/WeatherForecast` | Todos (autenticado) | Endpoint modelo do scaffolding inicial, mantido por decisão registrada e protegido pela autenticação. |


---

## 11. Autenticação

O login e a sessão usam cookie; não há cadastro público. Estas são as cinco
rotas de autenticação:

### POST /api/auth/login

Anônimo e sem token antiforgery. Corpo: `{ "email": "...", "senha": "..." }`.
Sucesso: `200` com `{ id, email, nome }` e cookie de autenticação
persistente. Falha — e-mail inexistente, senha incorreta ou conta
bloqueada após 5 tentativas (bloqueio de 5 minutos) — retorna o
mesmo `401` genérico, sem revelar se a conta existe. O login é
limitado por IP de origem: 10 tentativas a cada 5 minutos (janela
deslizante, sem fila); acima disso, `429` ProblemDetails
(`application/problem+json`) com header `Retry-After` em segundos,
sem mencionar conta alguma e sem alimentar o bloqueio por conta.
Atrás de proxy reverso, os
forwarded headers só são aceitos de proxies/redes confiáveis
declarados na configuração (`Proxy`, desligado por padrão).

### POST /api/auth/trocar-senha

Autenticado e com token antiforgery. Troca a senha do usuário da
sessão — o usuário vem das claims, nunca do corpo. Corpo:
`{ "senhaAtual": "...", "senhaNova": "..." }`. Sucesso: `204`, com o
cookie de autenticação renovado para a sessão atual continuar ativa
após a mudança do security stamp. Senha atual incorreta, nova senha
igual à atual ou fora da política do Identity: `400` ProblemDetails
com a mensagem para corrigir a tentativa, sem alterar nada; sem
sessão, `401`; sem token antiforgery, o `400` genérico das demais
escritas. A rota tem rate limiting próprio: 10 tentativas a cada
5 minutos por usuário autenticado e IP de origem (janela
deslizante, sem fila); acima disso, `429` ProblemDetails
(`application/problem+json`) com header `Retry-After` em segundos.
Estourar a cota não alimenta o lockout do Identity nem bloqueia a
conta — só esta rota espera a janela. Não é recuperação: quem não
conhece a senha atual não usa esta rota.

### POST /api/auth/logout

Autenticado e com token antiforgery. Encerra a sessão: `204`.

### GET /api/auth/me

Autenticado. Retorna `{ id, email, nome }` da sessão atual;
sem sessão, `401`.

### GET /api/auth/csrf

Autenticado. Emite o cookie antiforgery e retorna
`{ "token": "..." }` para o cliente guardar em memória e enviar
em `X-CSRF-TOKEN` nas operações de escrita.

Não há rota de recuperação de senha nem de cadastro. A
troca administrativa da senha da conta proprietária continua por linha de
comando (`--trocar-senha-proprietario=true`, validando a senha
atual, com e-mail e senhas em variáveis de ambiente da sessão), e o
provisionamento de um usuário autorizado também
(`--provisionar-usuario=true`, e-mail não confirmado, idempotente).
A recuperação de quem esqueceu a senha é administrativa
(`--redefinir-senha-usuario=true`, token gerado e consumido no
mesmo processo, sem e-mail nem endpoint; limpa o bloqueio
temporário, mas preserva revogação administrativa), e o acesso
pode ser revogado e restaurado administrativamente
(`--revogar-acesso-usuario=true` /
`--restaurar-acesso-usuario=true`): revogar impede login novo na
hora, sem excluir dados, e uma sessão já aberta pode sobreviver
até a próxima revalidação do security stamp (intervalo padrão de
30 minutos). Os seis modos administrativos são mutuamente
exclusivos; cookies emitidos antes da troca podem sobreviver até
a próxima revalidação do security stamp.
