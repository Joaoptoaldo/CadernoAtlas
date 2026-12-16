using CadernoAtlas.Api.Services;
using Npgsql;

namespace CadernoAtlas.Api.Tests;

public sealed class ErrosPostgreSqlTests
{
    [Fact]
    public void EhViolacaoDeSobreposicaoDeSessao_ConstraintEsperada_RetornaVerdadeiro()
    {
        var excecao = CriarPostgresException(
            PostgresErrorCodes.ExclusionViolation,
            "EX_SessoesEstudo_SemSobreposicaoAtiva");

        Assert.True(
            ErrosPostgreSql.EhViolacaoDeSobreposicaoDeSessao(excecao));
    }

    [Fact]
    public void EhViolacaoDeSobreposicaoDeSessao_OutraConstraint_RetornaFalso()
    {
        var excecao = CriarPostgresException(
            PostgresErrorCodes.ExclusionViolation,
            "OUTRA_CONSTRAINT");

        Assert.False(
            ErrosPostgreSql.EhViolacaoDeSobreposicaoDeSessao(excecao));
    }

    [Fact]
    public void EhViolacaoDeSobreposicaoDeSessao_OutroSqlState_RetornaFalso()
    {
        var excecao = CriarPostgresException(
            PostgresErrorCodes.UniqueViolation,
            "EX_SessoesEstudo_SemSobreposicaoAtiva");

        Assert.False(
            ErrosPostgreSql.EhViolacaoDeSobreposicaoDeSessao(excecao));
    }

    [Fact]
    public void EhDeadlock_SqlStateDeDeadlock_RetornaVerdadeiro()
    {
        var excecao = CriarPostgresException(
            PostgresErrorCodes.DeadlockDetected);

        Assert.True(ErrosPostgreSql.EhDeadlock(excecao));
        Assert.False(ErrosPostgreSql.EhFalhaDeSerializacao(excecao));
    }

    [Fact]
    public void EhFalhaDeSerializacao_SqlStateDeSerializacao_RetornaVerdadeiro()
    {
        var excecao = CriarPostgresException(
            PostgresErrorCodes.SerializationFailure);

        Assert.True(ErrosPostgreSql.EhFalhaDeSerializacao(excecao));
        Assert.False(ErrosPostgreSql.EhDeadlock(excecao));
    }

    [Fact]
    public void Classificacao_ExcecaoEncapsulada_InspecionaCadeiaInterna()
    {
        var interna = CriarPostgresException(
            PostgresErrorCodes.DeadlockDetected);
        var excecao = new InvalidOperationException(
            "Falha ao salvar.", interna);

        Assert.True(ErrosPostgreSql.EhDeadlock(excecao));
    }

    [Fact]
    public void Classificacao_ExcecaoComum_RetornaFalso()
    {
        var excecao = new InvalidOperationException("Erro qualquer.");

        Assert.False(
            ErrosPostgreSql.EhViolacaoDeSobreposicaoDeSessao(excecao));
        Assert.False(ErrosPostgreSql.EhDeadlock(excecao));
        Assert.False(ErrosPostgreSql.EhFalhaDeSerializacao(excecao));
    }

    private static PostgresException CriarPostgresException(
        string sqlState,
        string? constraintName = null)
    {
        return new PostgresException(
            messageText: "Erro simulado para teste.",
            severity: "ERROR",
            invariantSeverity: "ERROR",
            sqlState: sqlState,
            detail: null,
            hint: null,
            position: 0,
            internalPosition: 0,
            internalQuery: null,
            where: null,
            schemaName: null,
            tableName: null,
            columnName: null,
            dataTypeName: null,
            constraintName: constraintName,
            file: null,
            line: null,
            routine: null);
    }
}
