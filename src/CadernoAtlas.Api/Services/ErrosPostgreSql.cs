using Npgsql;

namespace CadernoAtlas.Api.Services;

/// <summary>
/// Classifica erros do PostgreSQL que representam conflitos
/// esperados das sessões de estudo, para os serviços traduzirem em
/// resultado sem depender diretamente do Npgsql.
/// </summary>
public static class ErrosPostgreSql
{
    private const string ConstraintSemSobreposicaoAtiva =
        "EX_SessoesEstudo_SemSobreposicaoAtiva";

    public static bool EhViolacaoDeSobreposicaoDeSessao(Exception excecao)
    {
        return EhSqlState(
            excecao,
            PostgresErrorCodes.ExclusionViolation,
            ConstraintSemSobreposicaoAtiva);
    }

    public static bool EhDeadlock(Exception excecao)
    {
        return EhSqlState(
            excecao,
            PostgresErrorCodes.DeadlockDetected);
    }

    public static bool EhFalhaDeSerializacao(Exception excecao)
    {
        return EhSqlState(
            excecao,
            PostgresErrorCodes.SerializationFailure);
    }

    private static bool EhSqlState(
        Exception excecao,
        string sqlState,
        string? constraint = null)
    {
        for (Exception? atual = excecao;
            atual is not null;
            atual = atual.InnerException)
        {
            if (atual is PostgresException postgresException
                && postgresException.SqlState == sqlState
                && (constraint is null
                    || postgresException.ConstraintName == constraint))
            {
                return true;
            }
        }

        return false;
    }
}
