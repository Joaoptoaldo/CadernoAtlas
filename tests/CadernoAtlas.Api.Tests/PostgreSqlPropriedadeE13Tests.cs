using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using System.Data.Common;

namespace CadernoAtlas.Api.Tests;

// E1.3: constraints por usuário e pré-checagem da migration,
// validadas em PostgreSQL real.
[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlPropriedadeE13Tests(
    PostgreSqlSessoesEstudoFixture fixture)
{
    private async Task<Guid> CriarSegundoUsuarioAsync(AppDbContext db)
    {
        var email = $"segundo-{Guid.NewGuid():N}@cadernoatlas.local";
        var usuario = new Usuario
        {
            UserName = email,
            Email = email,
            NormalizedUserName = email.ToUpperInvariant(),
            NormalizedEmail = email.ToUpperInvariant(),
            EmailConfirmed = true
        };
        db.Users.Add(usuario);
        await db.SaveChangesAsync();
        return usuario.Id;
    }

    private static Concurso NovoConcurso(Guid usuarioId) => new()
    {
        UsuarioId = usuarioId,
        Nome = $"Concurso E1.3 {Guid.NewGuid():N}",
        Orgao = "Órgão E1.3"
    };

    private static ConcursoOrigemExterna NovaOrigem(
        Guid usuarioId, int concursoId, string identificador) => new()
    {
        UsuarioId = usuarioId,
        ConcursoId = concursoId,
        CodigoFonte = "vagalix",
        IdentificadorExterno = identificador,
        NomeFonte = "Vagalix",
        Licenca = "CC BY 4.0",
        Atribuicao = "Fonte: Vagalix"
    };

    [Fact]
    public async Task Origem_MesmoIdentificadorDoisUsuarios_Permitida()
    {
        await using var db = fixture.CreateDbContext();
        var usuarioB = await CriarSegundoUsuarioAsync(db);
        var identificador = $"e13-{Guid.NewGuid():N}";

        var concursoA = NovoConcurso(fixture.UsuarioIdTeste);
        var concursoB = NovoConcurso(usuarioB);
        db.Concursos.AddRange(concursoA, concursoB);
        await db.SaveChangesAsync();

        db.ConcursosOrigensExternas.AddRange(
            NovaOrigem(fixture.UsuarioIdTeste, concursoA.Id, identificador),
            NovaOrigem(usuarioB, concursoB.Id, identificador));
        await db.SaveChangesAsync();

        Assert.Equal(
            2,
            await db.ConcursosOrigensExternas.CountAsync(
                o => o.IdentificadorExterno == identificador));
    }

    [Fact]
    public async Task Origem_DuplicadaMesmoUsuario_Rejeitada()
    {
        await using var db = fixture.CreateDbContext();
        var identificador = $"e13-{Guid.NewGuid():N}";
        var concurso = NovoConcurso(fixture.UsuarioIdTeste);
        db.Concursos.Add(concurso);
        await db.SaveChangesAsync();

        db.ConcursosOrigensExternas.Add(
            NovaOrigem(fixture.UsuarioIdTeste, concurso.Id, identificador));
        await db.SaveChangesAsync();

        db.ConcursosOrigensExternas.Add(
            NovaOrigem(fixture.UsuarioIdTeste, concurso.Id, identificador));
        var excecao = await Assert.ThrowsAsync<DbUpdateException>(
            () => db.SaveChangesAsync());
        Assert.Equal("23505", ObterSqlState(excecao));
    }

    [Fact]
    public async Task Origem_ConcursoDeOutroDono_RejeitadaPelaFkComposta()
    {
        await using var db = fixture.CreateDbContext();
        var usuarioB = await CriarSegundoUsuarioAsync(db);
        var concursoA = NovoConcurso(fixture.UsuarioIdTeste);
        db.Concursos.Add(concursoA);
        await db.SaveChangesAsync();

        // Origem do usuário B apontando para concurso do usuário A.
        db.ConcursosOrigensExternas.Add(
            NovaOrigem(usuarioB, concursoA.Id, $"e13-{Guid.NewGuid():N}"));
        var excecao = await Assert.ThrowsAsync<DbUpdateException>(
            () => db.SaveChangesAsync());
        Assert.Equal("23503", ObterSqlState(excecao));
    }

    [Fact]
    public async Task Sessoes_SobreposicaoMesmoUsuarioRejeitaEntreUsuariosPermite()
    {
        await using var db = fixture.CreateDbContext();
        var usuarioB = await CriarSegundoUsuarioAsync(db);
        var data = new DateOnly(2035, 1, 1)
            .AddDays(Random.Shared.Next(0, 10_000));

        SessaoEstudo NovaSessao(Guid usuarioId) => new()
        {
            UsuarioId = usuarioId,
            Titulo = "Sessão E1.3",
            DataPlanejada = data,
            HoraInicioPlanejada = new TimeOnly(9, 0),
            DuracaoPlanejadaMinutos = 60,
            Situacao = SituacaoSessaoEstudo.Planejada
        };

        db.SessoesEstudo.Add(NovaSessao(fixture.UsuarioIdTeste));
        await db.SaveChangesAsync();

        // Mesmo horário, outro usuário: permitido.
        db.SessoesEstudo.Add(NovaSessao(usuarioB));
        await db.SaveChangesAsync();

        // Mesmo usuário, mesmo horário: rejeitado (23P01).
        db.SessoesEstudo.Add(NovaSessao(fixture.UsuarioIdTeste));
        var excecao = await Assert.ThrowsAsync<DbUpdateException>(
            () => db.SaveChangesAsync());
        Assert.Equal("23P01", ObterSqlState(excecao));
    }

    [Theory]
    [InlineData("DemandasAcademicas")]
    [InlineData("SessoesEstudo")]
    [InlineData("DisponibilidadesEstudo")]
    [InlineData("Cadernos")]
    [InlineData("Concursos")]
    [InlineData("ConcursosOrigensExternas")]
    public async Task Migration_ComNulo_FalhaSemApagarDados(string tabela)
    {
        var schema = $"test_e13_{Guid.NewGuid():N}";
        var builder = new NpgsqlConnectionStringBuilder(
            fixture.ConnectionString)
        {
            SearchPath = schema
        };
        var schemaConnectionString = builder.ConnectionString;

        await using var admin = new NpgsqlConnection(schemaConnectionString);
        await admin.OpenAsync();
        try
        {
            await using (var cmd = admin.CreateCommand())
            {
                cmd.CommandText =
                    $@"CREATE SCHEMA IF NOT EXISTS ""{schema}""";
                await cmd.ExecuteNonQueryAsync();
            }

            var (ctx, migrator) = GetContextAndMigrator(
                schemaConnectionString, schema);
            try
            {
                await migrator.MigrateAsync(
                    "20261216032417_AdicionarUsuarioIdAnulavel");
                await InserirRegistroSemDonoAsync(
                    schemaConnectionString, tabela);

                var excecao = await Assert.ThrowsAnyAsync<Exception>(
                    () => migrator.MigrateAsync());
                Assert.Contains(tabela, excecao.ToString());
                // A mensagem precisa vir da pré-checagem, não do
                // erro genérico do ALTER COLUMN ... SET NOT NULL.
                Assert.Contains(
                    "ainda possui registros sem UsuarioId",
                    excecao.ToString());

                // O registro continua lá: nada foi apagado.
                await using var conn = new NpgsqlConnection(
                    schemaConnectionString);
                await conn.OpenAsync();
                await using var cmd = conn.CreateCommand();
                cmd.CommandText =
                    $"""SELECT count(*) FROM "{tabela}" WHERE "UsuarioId" IS NULL""";
                Assert.Equal(
                    1L, Convert.ToInt64(await cmd.ExecuteScalarAsync()));
            }
            finally
            {
                await ctx.DisposeAsync();
            }
        }
        finally
        {
            await using var cleanup = new NpgsqlConnection(
                fixture.ConnectionString);
            await cleanup.OpenAsync();
            await using var cmd = cleanup.CreateCommand();
            cmd.CommandText =
                $@"DROP SCHEMA IF EXISTS ""{schema}"" CASCADE";
            await cmd.ExecuteNonQueryAsync();
        }
    }

    private static async Task InserirRegistroSemDonoAsync(
        string connectionString, string tabela)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync();

        string sql = tabela switch
        {
            "DemandasAcademicas" => """
                INSERT INTO "DemandasAcademicas"
                    ("Titulo", "Tipo", "Importancia", "Situacao", "CriadoEm")
                VALUES ('Sem dono', 'Outro', 'Media', 'Pendente', now())
                """,
            "SessoesEstudo" => """
                INSERT INTO "SessoesEstudo"
                    ("Titulo", "DataPlanejada", "HoraInicioPlanejada",
                     "DuracaoPlanejadaMinutos", "Situacao", "CriadoEm")
                VALUES ('Sem dono', '2035-01-01', '09:00', 60,
                        'Planejada', now())
                """,
            "DisponibilidadesEstudo" => """
                INSERT INTO "DisponibilidadesEstudo"
                    ("Data", "HoraInicio", "HoraFim", "CriadoEm")
                VALUES ('2035-01-01', '09:00', '11:00', now())
                """,
            "Cadernos" => """
                INSERT INTO "Cadernos" ("Titulo", "CriadoEm")
                VALUES ('Sem dono', now())
                """,
            "Concursos" => """
                INSERT INTO "Concursos" ("Nome", "Orgao", "CriadoEm")
                VALUES ('Sem dono', 'Órgão', now())
                """,
            "ConcursosOrigensExternas" => """
                INSERT INTO "AspNetUsers"
                    ("Id", "UserName", "NormalizedUserName", "Email",
                     "NormalizedEmail", "EmailConfirmed",
                     "PhoneNumberConfirmed", "TwoFactorEnabled",
                     "LockoutEnabled", "AccessFailedCount")
                VALUES ('11111111-1111-1111-1111-111111111111',
                        'dono@cadernoatlas.local', 'DONO@CADERNOATLAS.LOCAL',
                        'dono@cadernoatlas.local', 'DONO@CADERNOATLAS.LOCAL',
                        true, false, false, true, 0);
                INSERT INTO "Concursos"
                    ("Nome", "Orgao", "CriadoEm", "UsuarioId")
                VALUES ('Com dono', 'Órgão', now(),
                        '11111111-1111-1111-1111-111111111111');
                INSERT INTO "ConcursosOrigensExternas"
                    ("ConcursoId", "CodigoFonte", "IdentificadorExterno",
                     "NomeFonte", "Licenca", "Atribuicao", "ImportadoEmUtc")
                SELECT "Id", 'vagalix', 'sem-dono', 'Vagalix',
                       'CC BY 4.0', 'Fonte: Vagalix', now()
                FROM "Concursos" LIMIT 1
                """,
            _ => throw new ArgumentOutOfRangeException(nameof(tabela))
        };

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }

    private static string? ObterSqlState(DbUpdateException excecao)
    {
        for (Exception? atual = excecao;
             atual is not null;
             atual = atual.InnerException)
        {
            if (atual is PostgresException postgres)
            {
                return postgres.SqlState;
            }
        }

        return null;
    }

    private sealed class SearchPathInterceptor(string schema)
        : DbCommandInterceptor
    {
        public override InterceptionResult<DbDataReader> ReaderExecuting(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result)
        {
            if (command.Connection?.State
                == System.Data.ConnectionState.Open)
            {
                command.CommandText =
                    $@"SET search_path TO ""{schema}""; "
                    + command.CommandText;
            }
            return result;
        }

        public override InterceptionResult<int> NonQueryExecuting(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result)
        {
            if (command.Connection?.State
                == System.Data.ConnectionState.Open)
            {
                command.CommandText =
                    $@"SET search_path TO ""{schema}""; "
                    + command.CommandText;
            }
            return result;
        }

        public override InterceptionResult<object> ScalarExecuting(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<object> result)
        {
            if (command.Connection?.State
                == System.Data.ConnectionState.Open)
            {
                command.CommandText =
                    $@"SET search_path TO ""{schema}""; "
                    + command.CommandText;
            }
            return result;
        }
    }

    private static (AppDbContext, IMigrator) GetContextAndMigrator(
        string connectionString, string schema)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(connectionString)
            .AddInterceptors(new SearchPathInterceptor(schema))
            .Options;
        var context = new AppDbContext(options);
        return (context, context.GetService<IMigrator>());
    }
}
