# Testes específicos do PostgreSQL

Os testes gerais usam SQLite em memória por meio de `CustomWebApplicationFactory`. Essa estratégia é adequada para controllers, validações e regras de negócio gerais, mas não substitui o PostgreSQL para a constraint de exclusão GiST que impede a sobreposição entre sessões `Planejada` e `EmAndamento`. SQLite não oferece essa mesma implementação de range types, índice GiST e exclusion constraint.

A configuração geral do ambiente, a geração de scripts e a aplicação revisada de migrations estão em [ambiente-postgresql.md](ambiente-postgresql.md). Este documento trata somente da categoria de testes que precisa de um banco PostgreSQL separado.

## Pré-requisitos

- PostgreSQL em execução.
- O banco descartável dedicado `cadernoatlas_test`.
- As migrations disponíveis no projeto.
- Uma connection string fornecida pela variável de ambiente `CADERNOATLAS_POSTGRES_TEST_CONNECTION_STRING`.

A fixture rejeita a execução se a variável não estiver definida. Ela também lê o nome do banco da connection string e exige que ele termine em `_test`; para esta suíte, configure o banco dedicado `cadernoatlas_test`. Essa proteção evita que a categoria seja executada acidentalmente contra o banco de desenvolvimento `cadernoatlas`. A variável não deve conter credenciais em documentação, logs ou arquivos versionados.

## Execução

No PowerShell, configure a variável apenas no processo da sessão atual e execute a categoria:

```powershell
$env:CADERNOATLAS_POSTGRES_TEST_CONNECTION_STRING = "<connection-string-do-banco-dedicado>"
dotnet test .\CadernoAtlas.slnx --filter "Category=PostgreSql"
```

O comando usa o trait `[Trait("Category", "PostgreSql")]`, definido nos arquivos de teste dessa categoria (por exemplo `PostgreSqlSessoesEstudoTests.cs` e `PostgreSqlSecoesAnotacoesCadernoTests.cs`, que cobre índices, cascata e FK de seções e anotações de caderno). Não use o banco de desenvolvimento `cadernoatlas` como banco descartável. A separação entre o banco local de desenvolvimento e um banco dedicado de testes deve ser mantida também no CI.

## Comportamento da fixture

`PostgreSqlSessoesEstudoFixture.InitializeAsync`:

1. lê `CADERNOATLAS_POSTGRES_TEST_CONNECTION_STRING`;
2. valida o sufixo `_test` do nome do banco;
3. cria um `AppDbContext` configurado com `UseNpgsql`;
4. chama `Database.MigrateAsync()` antes dos testes.

Os testes usam transações por caso. A fixture não descarta nem recria o banco ao final; o banco dedicado deve ser provisionado e isolado pelo ambiente que executa a suíte.

A factory PostgreSQL (`PostgreSqlWebApplicationFactory`) autentica pelo fluxo real de login e CSRF e oferece, além da conta proprietária de teste, um segundo usuário opt-in e logável (`CriarClienteSegundoUsuario`, idempotente, mesmas constantes da factory geral) para os testes de acesso cruzado do isolamento por proprietário (E3). Como o banco de teste é compartilhado e persistente entre execuções, o segundo usuário é uma conta fixa e registros criados por ele persistem: testes cruzados devem usar títulos/identificadores únicos e afirmar sobre os ids criados no próprio teste, nunca sobre contagens globais. O isolamento por proprietário está concluído e testado (E3) e o cadastro público segue desabilitado; o segundo usuário real ainda não foi liberado.

## Cenários cobertos

Os testes verificam:

- sobreposição entre duas sessões `Planejada`;
- sobreposição entre sessões `Planejada` e `EmAndamento`;
- sessões ativas que atravessam a meia-noite;
- atualizações que passam a criar sobreposição;
- intervalos adjacentes que apenas tocam o limite `[início, fim)`;
- sessões `Concluida` ou `Cancelada` que podem sobrepor sessões ativas, pois não participam da constraint.

## Estado e pendências

Conforme confirmação recebida, a migration `20261017182658_ImpedirSobreposicaoSessoesAtivas` foi aplicada com sucesso ao banco local `cadernoatlas` por meio de um script SQL. Essa aplicação não comprova a execução dos testes específicos da constraint.

Conforme resultado local informado, em 18/10/2026 a categoria PostgreSQL concluiu com **11 testes aprovados, 0 falhas e 0 ignorados**. Esse resultado corresponde à execução da suíte de integração PostgreSQL real; a ausência de um teste específico de `40001` não representa falha geral da suíte.

O workflow [`.github/workflows/dotnet.yml`](../.github/workflows/dotnet.yml) provisiona PostgreSQL 16 com o banco de testes `cadernoatlas_test`, configura `CADERNOATLAS_POSTGRES_TEST_CONNECTION_STRING` e executa `dotnet test` sem filtro, incluindo a categoria PostgreSQL. Conforme resultado de CI informado para 18/10/2026, a execução terminou com sucesso: [workflow run 39132920598](https://github.com/Joaoptoaldo/CadernoAtlas/actions/runs/39132920598).

Os testes gerais da factory usam SQLite em memória; eles não substituem a suíte de integração que roda contra PostgreSQL real nem cobrem todas as constraints específicas do provedor. A suíte PostgreSQL já aprovada não reproduz especificamente uma falha real de serialização `40001` durante a confirmação do planejamento semanal. Esse cenário permanece pendente de cobertura dedicada. Continue usando somente o banco descartável `cadernoatlas_test`; nunca aponte os testes para o banco remoto `development`.
