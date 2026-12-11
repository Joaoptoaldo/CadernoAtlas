# Integração externa de concursos públicos - CadernoAtlas

**Especificação técnica e plano de implementação**
**Versão:** 2.8
**Última atualização:** 11/12/2026
**Status:** Backend de descoberta/importação integrado à `main` pela PR #26 e proveniência nos contratos da API integrada pela PR #27. A descoberta externa pela interface, incluindo revisão humana, importação explícita e identificação de concursos já importados, foi integrada à `main` pelas PRs #28 e #29. A gestão interna de concursos está implementada na branch `feat/web-gerenciar-concursos`; exclusão, disciplinas e tópicos não estão incluídos. Sincronização automática permanece como evolução futura.

---

## 1. Objetivo

Documentar a investigação de APIs externas para consulta de concursos públicos brasileiros e definir uma arquitetura que permita integrar essas fontes sem acoplar o frontend React aos fornecedores externos.

A integração deve aproveitar o domínio de concursos já existente, manter o fornecedor externo substituível e continuar funcionando mesmo quando o provedor estiver indisponível.

---

## 2. Pesquisa das fontes externas (Verificação em 13/11/2026)

Abaixo estão registradas as análises e comparações das fontes externas investigadas. Os dados e termos foram verificados em 13/11/2026, sendo tratados como hipóteses e propostas de estudo, sem confirmar obrigatoriamente permissões definitivas de uso comercial ou em produção.

### 2.1. Editais do Brasil

- **Documentação:** https://editaisdobrasil.com/openapi.json
- **Catálogo:** https://editaisdobrasil.com/concursos.json
- **Termos:** https://editaisdobrasil.com/termos

**Informações verificadas em 13/11/2026:**
- O endpoint `/concursos.json` está documentado como acessível sem chave.
- Disponibiliza concursos abertos, previstos e realizados.
- Os registros podem conter órgão, banca, vagas, cargos, remuneração, taxa de inscrição, inscrições, cronograma e links.
- A documentação declara atualização horária.
- Os termos informam que consultar um concurso individual é gratuito, mas percorrer listas inteiras depende de assinatura.
- Os termos proíbem extração em massa fora da API e redistribuição do conteúdo organizado pelo serviço.

**Decisão:** manter como fonte candidata, sem aprovar sua utilização no CadernoAtlas até esclarecer com o fornecedor as condições de consulta, armazenamento, exibição, importação e redistribuição dos dados. Não interpretar a disponibilidade pública do endpoint como autorização irrestrita de uso.

### 2.2. QAPI

- **Documentação:** https://qapi.otunac.com/docs
- **Site:** https://qapi.otunac.com/

**Informações verificadas em 13/11/2026:**
- Possui endpoints de concursos e conteúdo programático.
- Oferece filtros por órgão, banca, situação, ano, cargo, região e estado.
- Exige API Key.
- Cobra R$ 0,01 por requisição REST, com créditos pré-pagos.
- Limita a paginação a dez registros por página.
- Pode oferecer recursos interessantes para uma futura expansão da vertical de concursos.

**Decisão:** alternativa tecnicamente interessante, mas não atende ao requisito de integração sem custo.

### 2.3. Dados.gov.br e fontes governamentais

- **API:** https://www.gov.br/conecta/catalogo/apis/api-portal-de-dados-abertos
- **Portal:** https://dados.gov.br/

**Informações verificadas em 13/11/2026:**
- A API do Portal Brasileiro de Dados Abertos permite consultar conjuntos de dados e metadados. Não foi identificada, nesta pesquisa, uma API nacional oficial pronta que disponibilize um catálogo estruturado e abrangente de concursos públicos.
- Não se deve confundir APIs de licitações, compras governamentais e outras modalidades de concursos com uma API de concursos públicos para provimento de cargos.
- Manter a possibilidade de investigar fontes oficiais específicas de órgãos, universidades, estados e municípios em uma etapa futura.

### 2.4. Vagalix

- **Página de dados abertos:** https://www.vagalix.com.br/dados/
- **Catálogo JSON:** https://www.vagalix.com.br/dados/concursos-abertos.json
- **Termos de uso:** https://www.vagalix.com.br/termos/

A página de dados abertos disponibiliza arquivos CSV e JSON com informações de concursos públicos abertos.

O catálogo declara em seus metadados a licença Creative Commons Atribuição 4.0 Internacional (CC BY 4.0), com referência para https://creativecommons.org/licenses/by/4.0/. A licença aplica-se aos arquivos de dados abertos identificados pelo fornecedor, não aos termos gerais do site nem, automaticamente, a todo o conteúdo publicado nele.

O catálogo disponibiliza metadados de licença, atribuição, atualização e referência temporal, além de identificadores estáveis (`slug`) e informações dos concursos.

**Uso implementado:** o backend consulta o catálogo JSON de dados abertos do Vagalix. Ao importar, preserva o texto de atribuição declarado e registra separadamente os links para a página dos dados abertos e para a licença, de modo que a atribuição e os links exigidos possam ser apresentados junto aos dados.

Esta licença dos arquivos de dados abertos não altera os termos gerais do site e não constitui autorização irrestrita para copiar ou redistribuir o conteúdo integral do site. Outras formas de extração e redistribuição devem ser avaliadas separadamente.

---

## 3. Decisão arquitetural

A arquitetura desejada define a separação estrita entre:
- Concursos cadastrados no cadastro interno do CadernoAtlas.
- Concursos encontrados em catálogos externos.
- Dados externos ainda não confirmados ou importados.

### 3.1. Separação de responsabilidades e dependências

O design da solução baseia-se na separação estrita de responsabilidades entre as camadas:
- **Frontend React:** depende exclusivamente dos contratos HTTP definidos pela API do CadernoAtlas.
- **API do CadernoAtlas:** utiliza um adaptador dedicado para consultar o fornecedor externo e processar os dados.
- **Retorno de dados:** as respostas processadas e normalizadas retornam pela API própria ao frontend.
- **Isolamento de contratos:** detalhes internos, DTOs e particularidades do fornecedor externo não devem vazar para os contratos públicos da aplicação.

Dessa forma, o domínio interno permanece desacoplado do fornecedor, permitindo substituição transparente.

### 3.2. Armazenamento de identificadores externos

A persistência de proveniência está implementada na entidade `ConcursoOrigemExterna`, separada da entidade interna `Concurso`. Cada registro mantém a chave interna do concurso, o código estável da fonte (`vagalix`), o identificador externo (slug), URLs, licença, atribuição e metadados de referência e importação.

A combinação `CodigoFonte + IdentificadorExterno` é única no banco. Essa referência permite rastrear a origem sem substituir o `Id` interno nem incorporar os detalhes do fornecedor ao domínio de `Concurso`. A persistência está delimitada aos metadados necessários à proveniência dos arquivos de dados abertos utilizados.

### 3.3. Resiliência e tratamento de falhas

Os requisitos de resiliência e tratamento de falhas exigem que:
- A indisponibilidade, lentidão ou falha de comunicação com a fonte externa não pode, sob nenhuma hipótese, comprometer a listagem, consulta, edição ou manutenção dos concursos já cadastrados internamente no CadernoAtlas.
- Falhas do fornecedor externo devem ser comunicadas de forma transparente e controlada, sem apagar dados internos existentes nem provocar importações duplicadas.

---

## 4. Fluxo funcional de descoberta e importação

O backend do fluxo de descoberta e importação está implementado e integrado à
`main`. A interface Web implementa consulta, filtros, paginação, exibição da
proveniência, revisão humana dos dados e importação explícita. Também identifica
concursos já importados para evitar oferecer uma nova revisão/importação
indevida. Resultados incertos exigem reconciliação antes de uma nova tentativa;
respostas HTTP 503 são tratadas como erro conhecido e podem ser tentadas
novamente manualmente, sem reconciliação automática.

A gestão interna de concursos também está disponível na interface, com
consulta, pesquisa, visualização de detalhes, cadastro e edição, preservando
a proveniência. Nas operações com resultado incerto, o usuário pode tentar
reconciliar o resultado ou encerrar explicitamente o acompanhamento local.
O encerramento não cancela nem desfaz a operação no servidor; uma nova
tentativa pode gerar duplicidade ou sobrescrever dados. A interface apresenta
um aviso antes dessa decisão. Não inclui exclusão de concursos nem
gerenciamento de disciplinas ou tópicos. Sincronização automática, eventos
de cronograma e histórico de alterações continuam como evoluções futuras.

O fluxo completo previsto para descoberta e importação contém as etapas:

1. O usuário acessa a área de concursos no CadernoAtlas.
2. Consulta os concursos já cadastrados no cadastro interno do sistema.
3. Pode pesquisar concursos em uma fonte externa, quando o adaptador estiver habilitado e operacional.
4. Consulta e filtra as descobertas do catálogo externo; os resultados são exibidos sem cadastro automático.
5. Confere a proveniência e revisa os campos que serão usados no cadastro interno.
6. Seleciona um concurso e confirma explicitamente a importação, após revisão humana obrigatória.
7. A API valida os dados informados e cria o concurso interno e sua referência de origem.
8. O concurso passa a fazer parte do cadastro interno somente após a confirmação bem-sucedida.

**Regra fundamental:** A importação deve ser sempre explícita, nunca automática. O CadernoAtlas não deve tratar informações externas como verdade definitiva, especialmente datas, inscrições, situação e cronograma.

---

## 5. Contratos e compatibilidade com o sistema existente

A integração deve considerar o modelo atual da entidade `Concurso` e os contratos da API interna.

### 5.1. Campos atualmente relevantes no CadernoAtlas
- Nome
- Órgão
- Banca
- Número do edital
- Data de publicação
- Data da prova

### 5.2. Diretrizes de modelagem
- Não ampliar automaticamente a entidade interna para copiar todos os campos possíveis de um fornecedor externo.
- Diferenciar claramente:
  - Campos disponíveis na fonte externa.
  - Campos existentes atualmente no CadernoAtlas.
  - Campos que poderiam ser adicionados em uma evolução futura.
- O mapeamento usado na importação é:
  - `Nome`: informado pelo usuário; o catálogo não fornece um campo equivalente usado para preencher esse campo interno.
  - `Orgao` e `Banca`: podem ser sugeridos com os valores disponíveis na fonte e são revisáveis pelo usuário.
  - `NumeroEdital` e `DataPublicacao`: preenchidos manualmente quando não estiverem disponíveis na fonte.
  - `DataProva`: pode ser sugerida pela fonte; o valor confirmado enviado pelo usuário é o persistido.
- Não completar valores ausentes por inferência. Campos externos sem dado permanecem ausentes; o usuário decide o que informar nos campos internos.
- A identificação externa é vinculada ao cadastro interno sem substituir o identificador interno (`Id`) do CadernoAtlas.

### 5.3. Endpoints HTTP implementados

Os endpoints públicos pertencem à API do CadernoAtlas e não expõem tipos ou exceções específicos do fornecedor.

| Método e rota | Contrato e comportamento HTTP |
|---|---|
| `GET /api/concursos` | Retorna `200 OK` com a listagem de concursos; cada item inclui `origensExternas` com as referências de proveniência persistidas. A resposta é obtida do banco local, sem nova consulta ao fornecedor. |
| `GET /api/concursos/{id}` | Retorna `200 OK` com os dados do concurso e suas `origensExternas`, consultadas no banco local, sem nova consulta ao fornecedor; retorna `404 Not Found` quando o concurso não existe. |
| `POST /api/concursos` | Cadastra um concurso manual e retorna `201 Created` com `origensExternas` vazia. |
| `PUT /api/concursos/{id}` | Atualiza os dados internos e retorna `200 OK` com as referências de proveniência existentes preservadas; retorna `404 Not Found` quando o concurso não existe. |
| `GET /api/concursos/descobertas` | Consulta o catálogo atual sem criar registros internos. Aceita os filtros/paginação detalhados abaixo. Retorna `200 OK` com resultados paginados, contagens e metadados de proveniência. Parâmetros inválidos ou escolaridade fora dos valores permitidos retornam `400 Bad Request` com detalhes de validação. Falha ou indisponibilidade da fonte retorna `503 Service Unavailable`, sem expor detalhes internos do provedor. |
| `POST /api/concursos/descobertas/{identificadorExterno}/importar` | Recebe os campos internos revisados e importa explicitamente a descoberta. Retorna `201 Created` com o concurso criado e a proveniência registrada em `origensExternas`; `400 Bad Request` para identificador inválido ou corpo que falhe validação; `404 Not Found` quando o identificador não consta no catálogo consultado; `409 Conflict` se a origem já tiver sido importada, inclusive em corrida concorrente; e `503 Service Unavailable` se não for possível consultar o catálogo. |

Cada item de `origensExternas` expõe `codigoFonte`, `identificadorExterno`, `nomeFonte`, `urlFonte`, `urlOrigem`, `urlEditalOuPaginaOficial`, `licenca`, `urlLicenca`, `atribuicao`, `dataReferenciaCatalogo`, `catalogoAtualizadoEm` e `importadoEmUtc`. As respostas utilizam as referências já persistidas no banco local, sem consultar novamente o fornecedor para expor a proveniência.

Parâmetros do GET:
- `termo`, `banca`: até 100 caracteres; `uf`: sigla de dois caracteres; `escolaridade`: até 20 caracteres e um dos valores `fundamental`, `medio`, `tecnico` ou `superior`.
- `pagina`: mínimo 1, padrão 1; `tamanhoPagina`: de 1 a 50, padrão 20. Filtros de texto, UF, banca e escolaridade podem ser combinados.

Corpo do POST: `Nome` e `Orgao` são obrigatórios e devem ter de 2 a 150 caracteres; `Banca` é opcional (até 100 caracteres), `NumeroEdital` é opcional (até 50 caracteres), e `DataPublicacao` e `DataProva` são opcionais. A validação do contrato HTTP rejeita valores fora dessas regras com `400 Bad Request`.

O POST não cadastra os dados diretamente do catálogo como verdade confirmada: os campos persistidos são os enviados pelo usuário após revisão. A ausência da descoberta no catálogo atual não é compensada por dados inventados ou inferidos.

---

## 6. Contexto atual do CadernoAtlas e reaproveitamento

A API atual já possui recursos consolidados que devem ser preservados:

| Recurso existente | Capacidades atuais | Reaproveitamento na integração |
|---|---|---|
| Concursos | CRUD completo; nome, órgão, banca, número do edital, data de publicação e data da prova. | Receber concursos confirmados a partir de descobertas externas. |
| Disciplinas do edital | CRUD e ordenação por concurso. | Organizar matérias de cada concurso importado. |
| Tópicos do edital | Tópicos e subtópicos hierárquicos com status de estudo. | Acompanhar a cobertura do conteúdo programático. |
| Cadernos de estudo | CRUD de cadernos temáticos. | Organização de anotações e materiais. |
| Demandas acadêmicas e Tarefas | CRUD, prazos, importância, esforço e priorização. | Organização da preparação como trabalho executável (evolução posterior). |
| Disponibilidades e Sessões | Gestão de janelas de estudo e blocos de tempo. | Acompanhar a execução do estudo e planejamento semanal. |
| Health Checks | `/health/live` e `/health/ready`. | Preservar monitoramento da aplicação e do banco. |

---

## 7. Limitações e riscos

Devem ser considerados explicitamente os seguintes riscos e limitações:

- Dependência da disponibilidade de terceiros.
- Possíveis dados desatualizados ou incorretos nas fontes externas.
- Mudanças nos contratos e nas APIs dos fornecedores.
- Limites de uso e custos de requisição.
- Restrições de armazenamento, exibição e redistribuição impostas pelos termos das APIs.
- Necessidade de atribuição e links visíveis para as fontes oficiais.
- Risco de substituição do fornecedor externo.
- Risco de duplicidade na importação de concursos.
- Diferenças de formatos e qualidade entre diferentes fontes.
- Não afirmar que determinada fonte é gratuita para uso comercial ou redistribuição sem evidência documental.
- Necessidade de tratamento resiliente de falhas do fornecedor, garantindo que o cadastro interno permaneça intacto e funcional.

---

## 8. Roadmap

### Backend integrado à `main`

- Adaptador Vagalix (PR #26).
- Consulta e filtragem de descobertas externas.
- Paginação e metadados de proveniência.
- Persistência da origem externa em `ConcursoOrigemExterna`.
- Importação explícita com revisão humana.
- Proteção contra duplicidade e concorrência.
- Exposição das referências de proveniência nos contratos da API (PR #27).

### Interface Web implementada

- Consulta do catálogo externo com filtros e paginação.
- Apresentação dos metadados e da proveniência retornados pela API.
- Revisão humana dos dados e confirmação explícita da importação.
- Identificação de concursos já importados.
- Reconciliação obrigatória antes de repetir uma tentativa de importação externa com resultado incerto.
- Descoberta externa integrada à `main` pelas PRs #28 e #29.
- Gestão interna dos concursos cadastrados: consulta, pesquisa, visualização
  de detalhes, cadastro e edição, preservando a proveniência dos registros
  importados.
- Reconciliação de resultados incertos nas operações de cadastro e edição.
- Encerramento explícito do acompanhamento de mutações internas incertas,
  com aviso de que a operação original pode ter sido aplicada e de que
  uma nova tentativa pode gerar duplicidade ou sobrescrever dados.

### Pendente ou evolução futura

- Sincronização automática, webhooks e histórico de alterações; são possibilidades futuras, não decisões aprovadas nem funcionalidades implementadas.
- Avaliação de disciplinas, tópicos, conteúdos programáticos e demais evoluções.

**Nota:** Não antecipar integração com questões, provas ou inteligência artificial nesta etapa.

---

## 9. Política futura de atualização e cronograma

Não há sincronização posterior implementada. Caso uma sincronização seja proposta e aprovada futuramente:
- Dados recém-descobertos devem continuar sendo tratados como sugestões.
- Campos corrigidos manualmente não devem ser sobrescritos silenciosamente.
- Alterações de datas importantes devem exigir revisão ou mecanismo equivalente.
- O usuário deve visualizar valor anterior, novo valor e fonte.
- Eventos cancelados ou retificados não devem desaparecer sem histórico.

Concursos cadastrados manualmente continuam funcionando sem referência externa.

---

## 10. Considerações sobre webhooks e processamento assíncrono

Caso o fornecedor escolhido ofereça suporte nativo a webhooks, o fluxo recomendado para processamento assíncrono poderá adotar o padrão *at-least-once* com efeitos idempotentes:

1. Receber requisição.
2. Validar assinatura, timestamp e formato.
3. Derivar chave idempotente com base no protocolo do fornecedor.
4. Persistir a notificação em inbox estruturada antes de responder sucesso.
5. Processar resultados de forma assídua com garantia idempotente.

*Nota:* Trata-se de hipótese condicional ao suporte do provedor, não sendo requisito obrigatório da primeira implementação.

---

## 11. Reconciliação e sincronização periódica

A sincronização periódica (polling), caso suportada e permitida pelos limites, custos e termos de uso do fornecedor, poderá atuar de forma complementar ou alternativa aos webhooks.

Requisitos condicionais:
- consultar janelas suportadas pelo fornecedor;
- persistir cursor ou watermark, quando aplicável;
- aplicar backoff exponencial e respeitar `Retry-After` em respostas 429.

---

## 12. Transações e concorrência

- A consulta HTTP ao catálogo é realizada antes de iniciar a transação do PostgreSQL; a conexão transacional não fica aberta durante a chamada ao provedor.
- Após a validação da descoberta e dos dados revisados, concurso e `ConcursoOrigemExterna` são persistidos atomicamente na mesma transação.
- A verificação local prévia evita uma consulta externa desnecessária quando a origem já existe, mas não é suficiente para resolver corridas.
- O índice único sobre `CodigoFonte + IdentificadorExterno` é a proteção definitiva contra importações duplicadas. Se duas requisições concorrentes passarem pela verificação prévia, a restrição do banco impede a segunda gravação; a API trata essa violação específica e retorna `409 Conflict`.

---

## 13. Configuração, segurança e operação

### 13.1. Configuração efetiva

```json
{
  "Integracoes": {
    "Concursos": {
      "Enabled": false,
      "BaseAddress": "https://www.vagalix.com.br/",
      "TimeoutSeconds": 20
    }
  }
}
```

Essa é a configuração presente em `appsettings.json`. As opções são vinculadas à seção `Integracoes:Concursos` em `VagalixOptions`; os valores atualmente configurados são `Enabled = false`, endereço-base do Vagalix e timeout de 20 segundos. A URL base deve ser HTTP/HTTPS e o timeout validado deve estar entre 1 e 120 segundos.

Regras operacionais:
- não commitar chaves, tokens ou segredos;
- não expor segredo ao frontend;
- a integração deve permanecer desabilitada até ativação explícita por configuração.

### 13.2. Cliente HTTP e resiliência

O backend usa `IHttpClientFactory` com cliente tipado e timeout configurado por `VagalixOptions`. O `CancellationToken` é propagado à consulta HTTP.

Retry, tratamento específico de 429/`Retry-After` e métricas de duração/status não estão implementados; exigem avaliação e decisão antes de integrarem o escopo.

### 13.3. Logs, métricas e health checks

Os health checks existentes `/health/live` e `/health/ready` devem continuar refletindo a saúde do processo e do banco. O liveness não deve falhar porque o provedor externo está indisponível.

---

## 14. Interface Web

A interface implementa consulta e filtragem das descobertas externas, paginação
e apresentação da proveniência. Antes de importar, o usuário revisa os dados
pré-preenchidos e confirma explicitamente a operação; não há cadastro automático.
A interface consulta os concursos internos para identificar origens já
importadas e mostra esse estado nos resultados. Se uma tentativa tiver resultado
incerto, a reconciliação é necessária antes de um novo envio; um HTTP 503 é erro
conhecido e permite nova tentativa manual sem reconciliação.

A interface também oferece gestão dos concursos cadastrados internamente,
permitindo consultar, pesquisar, cadastrar e editar registros, além de
visualizar suas informações de proveniência.

A gestão interna permanece independente da descoberta e importação externa.
A interface não implementa, nesta etapa, a exclusão de concursos nem o
gerenciamento de disciplinas e tópicos dos editais.

Sincronização automática, eventos de cronograma e histórico de alterações
permanecem evoluções futuras, sujeitas a decisões específicas.

Estrutura React sugerida:

```text
src/CadernoAtlas.Web/src/features/
├── contests/
├── contest-discovery/
└── contest-schedules/
```

---

## 15. Plano de PRs

| PR | Escopo | Dependência |
|---|---|---|
| #26 — Backend | Adaptador Vagalix, descoberta filtrada e paginada, importação explícita e proteção contra duplicidade/concorrência. Integrada à `main`. | — |
| #27 — Proveniência | Exposição da proveniência nos contratos HTTP dos concursos. Integrada à `main`. | Backend da PR #26 |
| #28 e #29 — Interface de descoberta externa | Consulta externa com filtros, paginação e proveniência; revisão humana, importação explícita e identificação de concursos já importados. Integradas à `main`. | PRs #26 e #27 integradas à `main` |
| Branch `feat/web-gerenciar-concursos` — Gestão interna | Consulta, pesquisa, detalhes, cadastro e edição de concursos, com preservação da proveniência. | PRs #26, #27, #28 e #29 integradas à `main` |
| Evoluções futuras | Exclusão de concursos pela interface, sincronização automática, eventos de cronograma, histórico de alterações, webhooks e observabilidade adicional, somente após decisões específicas. | Hipóteses; escopo e permissões a validar |

---

## 16. Critérios de aceite

- **CA-01:** A API pública não expõe DTOs nem exceções específicas do provedor.
- **CA-02:** Endpoints existentes de concursos, disciplinas e tópicos continuam funcionando.
- **CA-03:** A integração pode ser desabilitada por configuração; a descoberta retorna indisponibilidade controlada sem comprometer o cadastro interno.
- **CA-04:** A indisponibilidade externa não apaga nem impede o uso dos dados internos.
- **CA-05:** Consultar descobertas não cria concurso; a importação exige confirmação explícita e revisão humana dos campos enviados.
- **CA-06:** A origem e o concurso interno são persistidos atomicamente; uma falha não deixa apenas metade do vínculo gravado.
- **CA-07:** O índice único em `CodigoFonte + IdentificadorExterno` impede duplicidade mesmo quando requisições concorrentes passam pela verificação prévia.
- **CA-08:** Uma tentativa concorrente de importar a mesma origem resulta em apenas um concurso e uma referência persistidos; as demais recebem `409 Conflict`.
- **CA-09:** A listagem e o detalhe dos concursos expõem as referências de proveniência persistidas sem exigir nova consulta ao fornecedor.
- **CA-10:** Concursos cadastrados manualmente retornam `origensExternas` vazia e a atualização dos dados internos não remove referências de proveniência existentes.

---

## 17. Riscos e critérios de parada

Interromper a integração com um provedor se:
- não houver permissão clara de uso em produção;
- o custo exceder o orçamento definido;
- a licença não permitir armazenar/exibir os dados necessários;
- limites forem incompatíveis com a necessidade.

Nesse caso, manter a arquitetura independente e avaliar outra fonte, sem remover ou degradar o cadastro manual de concursos.

---

## 18. Decisões e questões em aberto

### Classificação das diretrizes e propostas

| ID | Proposta / Decisão | Status / Natureza |
|---|---|---|
| D-01 | Integração independente do provedor, com adaptador próprio. | Implementado no backend integrado à `main` (PR #26) |
| D-02 | Revisão humana obrigatória antes da importação definitiva. | Implementada na interface Web; a importação exige confirmação explícita |
| D-03 | Cadastro manual preservado e independente de provedor externo. | Requisito fundamental preservado |
| D-04 | Avaliação de entidade própria de eventos de cronograma. | Hipótese / Evolução futura condicional |
| D-05 | Uso de webhooks e inbox persistida. | Hipótese condicional ao suporte do provedor |
| D-06 | Sincronização periódica por reconciliação. | Hipótese sujeita a custos, limites e termos |
| D-07 | Utilizar o catálogo de dados abertos Vagalix, preservando licença, atribuição e proveniência dos dados licenciados. | Implementado no backend integrado à `main` (PR #26); limitado aos arquivos declarados sob CC BY 4.0 |
| D-08 | Persistir `ConcursoOrigemExterna` com código estável `vagalix` e unicidade por `CodigoFonte + IdentificadorExterno`. | Implementado no backend integrado à `main` (PR #26) |
| D-09 | Expor descoberta paginada e importação explícita por contratos da API do CadernoAtlas, sem cadastro automático. | Implementado no backend integrado à `main` (PR #26) |
| D-10 | Expor referências de proveniência nos contratos HTTP dos concursos. | Implementado e integrado à `main` (PR #27) |

As decisões implementadas abrangem consulta, revisão humana e importação
explícita na interface; não aprovam sincronização automática, webhooks,
histórico ou outras evoluções futuras.

---

## 19. Estado atual da implementação

**Data de referência:** 11/12/2026

### 19.1 Backend implementado

A implementação atual contempla:

- Adaptador HTTP para o provedor Vagalix.
- Identificação estável do fornecedor por `CodigoFonte` com o valor `vagalix`.
- Consulta e filtragem de descobertas externas.
- Paginação dos resultados.
- Exposição dos metadados de proveniência.
- Exposição das referências de proveniência nos contratos HTTP: listagem e detalhe incluem as origens persistidas, cadastro manual retorna lista vazia, atualização preserva e retorna as origens existentes, e importação inclui a proveniência na resposta `201 Created`.
- Persistência de referências externas vinculadas a concursos internos.
- Importação explícita após revisão dos dados pelo usuário.
- Prevenção de duplicidade por índice único no PostgreSQL.
- Tratamento de concorrência e indisponibilidade do fornecedor.

### 19.2 Endpoints implementados

| Método | Endpoint | Responsabilidade |
|---|---|---|
| GET | `/api/concursos/descobertas` | Consultar e filtrar descobertas externas |
| POST | `/api/concursos/descobertas/{identificadorExterno}/importar` | Importar uma descoberta após confirmação |

### 19.3 Persistência e proveniência

A entidade `ConcursoOrigemExterna` registra:

- Código do fornecedor.
- Identificador externo.
- Nome e URLs da fonte.
- URL do registro externo.
- URL do edital ou página oficial.
- Licença e respectivo endereço.
- Atribuição exigida.
- Datas de referência e atualização do catálogo.
- Data de importação.

A combinação `CodigoFonte + IdentificadorExterno` possui restrição de unicidade.

A consulta HTTP ao catálogo ocorre antes da transação do PostgreSQL. A criação do concurso e de sua referência externa ocorre atomicamente na mesma transação; o índice único protege também contra importações concorrentes.

### 19.4 Regras da importação

- A descoberta não gera cadastro automaticamente.
- O usuário revisa os campos internos antes da confirmação.
- O identificador interno do CadernoAtlas é preservado.
- Dados externos não sobrescrevem cadastros existentes.
- A mesma referência externa não pode ser importada duas vezes.
- A indisponibilidade do provedor não compromete o cadastro interno.

### 19.5 Mapeamento de dados

O campo `Nome` é preenchido pelo usuário, pois não existe um campo equivalente no catálogo utilizado.

O órgão e a banca podem ser pré-preenchidos. Número do edital e data de publicação permanecem sob preenchimento manual quando não estiverem disponíveis.

A data da prova pode ser sugerida pela fonte, mas o valor enviado pelo usuário na confirmação é o que será persistido.

### 19.6 Funcionalidades ainda não implementadas na interface

Não fazem parte da implementação atual:

- Exclusão de concursos pela interface.
- Gerenciamento de disciplinas dos editais.
- Gerenciamento de tópicos e subtópicos.
- Sincronização automática de concursos.
- Histórico de alterações externas.
- Webhooks.
- Importação automática de disciplinas e tópicos.
- Integração com questões, provas ou inteligência artificial.

A evolução dessas funcionalidades dependerá de novas decisões arquiteturais e validações.

### 19.7 Testes da interface

Os testes da interface cobrem consulta, revisão, importação explícita e
identificação de concursos já importados, além da gestão interna de concursos:

- `tests/CadernoAtlas.Web.Tests/contest-discovery/contestDiscoveryPanel.test.jsx`
  cobre apresentação de resultados e metadados, paginação, seleção, bloqueios,
  marcador de concurso importado e estados de carregamento/erro da consulta
interna.
- `tests/CadernoAtlas.Web.Tests/contest-discovery/contestDiscoveryPage.test.jsx`
  cobre abertura e cancelamento da revisão, pré-preenchimento, confirmação
  explícita, atualização imediata do estado importado, bloqueios e fluxo de
  reabertura após erro recuperável.
- `tests/CadernoAtlas.Web.Tests/contest-discovery/contestImportForm.test.jsx`
  cobre os dados do formulário, validação, confirmação e apresentação dos
  estados da importação/reconciliação.
- `tests/CadernoAtlas.Web.Tests/hooks/useContestDiscoveries.test.jsx`
  cobre consulta, filtros, paginação e tratamento das respostas da API.
- `tests/CadernoAtlas.Web.Tests/hooks/useContestImport.test.jsx`
  cobre sucesso, erros conhecidos, HTTP 503 sem reconciliação e nova tentativa
  manual, resultados incertos, reconciliação e prevenção de POST duplicado.
- `tests/CadernoAtlas.Web.Tests/hooks/useImportedContestOrigins.test.jsx`
  cobre consulta das origens importadas, repetição após falha e atualização
  local após importação/reconciliação.
- `tests/CadernoAtlas.Web.Tests/contest-management/contestForm.test.jsx`
  cobre cadastro, edição, validação dos campos, normalização, erros,
  prevenção de submissões duplicadas e aviso para encerramento do
  acompanhamento incerto.
- `tests/CadernoAtlas.Web.Tests/contest-management/contestManagementPage.test.jsx`
  cobre listagem, pesquisa, detalhes, proveniência, links externos,
  carregamento, estados vazios, cadastro, edição e bloqueio de mutações
  durante atualização ou falha da consulta.
- `tests/CadernoAtlas.Web.Tests/contest-management/useContestManagementMutations.test.jsx`
  cobre cadastro, atualização, concorrência, resultados incertos,
  reconciliação e encerramento explícito do acompanhamento.
- `tests/CadernoAtlas.Web.Tests/hooks/useContestManagement.test.jsx`
  cobre consulta, cancelamento de requisições, atualização, retry e
  descarte de respostas obsoletas.

Os testes verificam os fluxos da interface em `jsdom`; não substituem a
validação ponta a ponta contra uma API real nem a revisão de usabilidade em
navegador real.

### 19.8 Validação técnica do backend

A implementação backend foi validada por compilação e suíte automatizada.

Validação técnica registrada para a implementação backend:
- Build concluído com êxito, com dois avisos de compilação.
- 241 testes aprovados, 0 falhas e 0 ignorados.
- Teste de concorrência executado no PostgreSQL, confirmando que duas importações simultâneas da mesma origem resultam em apenas um concurso e uma referência externa.
- Testadas também a unicidade, a chave estrangeira e a exclusão em cascata.
- `git diff --check` passou.

Essa validação é referente ao backend integrado à `main` pelas PRs #26 e #27.
Não comprova a validação ponta a ponta da interface contra a API real nem a
revisão da experiência em navegador real.
