using System;
using System.Data.Common;
using System.Linq;
using System.Threading.Tasks;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Xunit;

namespace CadernoAtlas.Api.Tests;

[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlConcursosOrigemExternaTests(
    PostgreSqlSessoesEstudoFixture fixture)
{
    private const string MigrationAlvoId =
        "20261210175038_RegistrarOrigemExternaDeConcursos";

    [Fact]
    public async Task Migration_RegistrarOrigemExternaDeConcursos_CriaTabelaEAplicaIntegridadeReferencial()
    {
        var schema = $"test_migration_{Guid.NewGuid():N}";
        var connectionString = fixture.ConnectionString;

        var builder = new NpgsqlConnectionStringBuilder(connectionString)
        {
            SearchPath = schema
        };
        var schemaConnectionString = builder.ConnectionString;

        await using var adminConn = new NpgsqlConnection(schemaConnectionString);
        await adminConn.OpenAsync();

        try
        {
            await using (var command = adminConn.CreateCommand())
            {
                command.CommandText = $@"CREATE SCHEMA IF NOT EXISTS ""{schema}""";
                await command.ExecuteNonQueryAsync();
            }

            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseNpgsql(schemaConnectionString)
                .Options;

            var (migrationContext, migrator) = GetContextAndMigrator(
                schemaConnectionString,
                schema);

            try
            {
                // Avança até a migration imediatamente anterior à migration sob teste.
                // Assim, o concurso é criado antes da nova tabela existir e podemos
                // comprovar que a atualização preserva dados já existentes.
                var migrationsDisponiveis = migrationContext.Database
                    .GetMigrations()
                    .ToList();
                var indiceMigrationAlvo = migrationsDisponiveis.IndexOf(MigrationAlvoId);

                Assert.True(
                    indiceMigrationAlvo > 0,
                    $"A migration {MigrationAlvoId} não foi encontrada ou não possui migration anterior.");

                var migrationAnteriorId = migrationsDisponiveis[indiceMigrationAlvo - 1];
                await migrator.MigrateAsync(migrationAnteriorId);

                var migrationsAntesDaAlvo = (
                    await migrationContext.Database.GetAppliedMigrationsAsync())
                    .ToList();
                Assert.Contains(migrationAnteriorId, migrationsAntesDaAlvo);
                Assert.DoesNotContain(MigrationAlvoId, migrationsAntesDaAlvo);

                int concursoId;
                int origemId;
                var identificadorExterno = $"concurso-teste-{Guid.NewGuid():N}";

                // Este registro já existe no banco antes de aplicar a migration nova.
                // Semeadura via SQL bruto: o schema está numa migration
                // antiga e o modelo atual já conhece colunas futuras
                // (ex.: UsuarioId), que ainda não existem aqui.
                await using (var seedConnection = new NpgsqlConnection(schemaConnectionString))
                {
                    await seedConnection.OpenAsync();
                    await using var seedCommand = seedConnection.CreateCommand();
                    seedCommand.CommandText = @"
                        INSERT INTO ""Concursos"" (""Nome"", ""Orgao"", ""CriadoEm"")
                        VALUES ('Concurso de integração PostgreSQL',
                                'Órgão de teste', @criadoEm)
                        RETURNING ""Id""";
                    seedCommand.Parameters.AddWithValue("criadoEm", DateTime.UtcNow);
                    concursoId = Convert.ToInt32(
                        await seedCommand.ExecuteScalarAsync());
                }

                // Aplica a migration sob teste no schema temporário.
                await migrator.MigrateAsync(MigrationAlvoId);

                var migrationsAplicadas = (
                    await migrationContext.Database.GetAppliedMigrationsAsync())
                    .ToList();
                Assert.Contains(MigrationAlvoId, migrationsAplicadas);

                // Daqui em diante o teste usa o modelo atual via EF,
                // então o schema avança até a migration mais recente.
                // Antes do fechamento do E1.3, reconcilia os registros
                // antigos sem dono como o backfill real faria.
                await migrator.MigrateAsync(
                    "20261216032417_AdicionarUsuarioIdAnulavel");
                var usuarioId = await BackfillTesteMigration
                    .ExecutarAsync(schemaConnectionString);
                await migrator.MigrateAsync();

                // A migration adiciona a tabela nova sem perder o concurso preexistente.
                await using (var context = new AppDbContext(options))
                {
                    var concursoPreservado = await context.Concursos
                        .AsNoTracking()
                        .SingleAsync(x => x.Id == concursoId);

                    Assert.Equal("Concurso de integração PostgreSQL", concursoPreservado.Nome);

                    var origem = CriarOrigem(concursoId, usuarioId, identificadorExterno);
                    context.ConcursosOrigensExternas.Add(origem);
                    await context.SaveChangesAsync();
                    origemId = origem.Id;
                }

                // A origem foi persistida e pode ser consultada pelo relacionamento.
                await using (var context = new AppDbContext(options))
                {
                    var origemPersistida = await context.ConcursosOrigensExternas
                        .AsNoTracking()
                        .SingleAsync(x => x.Id == origemId);

                    Assert.Equal(concursoId, origemPersistida.ConcursoId);
                    Assert.Equal("vagalix", origemPersistida.CodigoFonte);
                    Assert.Equal(identificadorExterno, origemPersistida.IdentificadorExterno);
                }

                // O índice único deve impedir a repetição da mesma origem externa.
                await using (var context = new AppDbContext(options))
                {
                    context.ConcursosOrigensExternas.Add(
                        CriarOrigem(concursoId, usuarioId, identificadorExterno));

                    var exception = await Assert.ThrowsAsync<DbUpdateException>(
                        () => context.SaveChangesAsync());

                    Assert.Equal("23505", ObterSqlState(exception));
                }

                // A FK deve impedir uma origem vinculada a concurso inexistente.
                await using (var context = new AppDbContext(options))
                {
                    context.ConcursosOrigensExternas.Add(
                        CriarOrigem(int.MaxValue, usuarioId, $"origem-sem-concurso-{Guid.NewGuid():N}"));

                    var exception = await Assert.ThrowsAsync<DbUpdateException>(
                        () => context.SaveChangesAsync());

                    Assert.Equal("23503", ObterSqlState(exception));
                }

                // A exclusão do concurso deve remover sua origem por ON DELETE CASCADE.
                await using (var context = new AppDbContext(options))
                {
                    var concurso = await context.Concursos
                        .SingleAsync(x => x.Id == concursoId);

                    context.Concursos.Remove(concurso);
                    await context.SaveChangesAsync();
                }

                await using (var context = new AppDbContext(options))
                {
                    var origensRestantes = await context.ConcursosOrigensExternas
                        .AsNoTracking()
                        .CountAsync(x => x.Id == origemId);

                    Assert.Equal(0, origensRestantes);
                }
            }
            finally
            {
                await migrationContext.DisposeAsync();
            }
        }
        finally
        {
            await using var cleanupConnection = new NpgsqlConnection(connectionString);
            await cleanupConnection.OpenAsync();

            await using var cleanupCommand = cleanupConnection.CreateCommand();
            cleanupCommand.CommandText = $@"DROP SCHEMA IF EXISTS ""{schema}"" CASCADE";
            await cleanupCommand.ExecuteNonQueryAsync();
        }
    }

    private static ConcursoOrigemExterna CriarOrigem(
        int concursoId,
        Guid usuarioId,
        string identificadorExterno)
    {
        return new ConcursoOrigemExterna
        {
            UsuarioId = usuarioId,
            ConcursoId = concursoId,
            CodigoFonte = "vagalix",
            IdentificadorExterno = identificadorExterno,
            NomeFonte = "Vagalix",
            UrlFonte = "https://www.vagalix.com.br/dados/",
            UrlOrigem = "https://www.vagalix.com.br/concursos/",
            Licenca = "CC BY 4.0",
            UrlLicenca = "https://creativecommons.org/licenses/by/4.0/",
            Atribuicao = "Fonte: Vagalix (vagalix.com.br), dados abertos sob licença CC BY 4.0"
        };
    }

    private sealed class SearchPathInterceptor(string schema) : DbCommandInterceptor
    {
        public override InterceptionResult<DbDataReader> ReaderExecuting(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result)
        {
            if (command.Connection?.State == System.Data.ConnectionState.Open)
            {
                command.CommandText = $@"SET search_path TO ""{schema}""; " + command.CommandText;
            }

            return result;
        }

        public override InterceptionResult<int> NonQueryExecuting(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result)
        {
            if (command.Connection?.State == System.Data.ConnectionState.Open)
            {
                command.CommandText = $@"SET search_path TO ""{schema}""; " + command.CommandText;
            }

            return result;
        }

        public override InterceptionResult<object> ScalarExecuting(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<object> result)
        {
            if (command.Connection?.State == System.Data.ConnectionState.Open)
            {
                command.CommandText = $@"SET search_path TO ""{schema}""; " + command.CommandText;
            }

            return result;
        }
    }

    private static (AppDbContext Context, IMigrator Migrator) GetContextAndMigrator(
        string connectionString,
        string schema)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(connectionString, npgsqlOptions =>
            {
                npgsqlOptions.CommandTimeout(30);
            })
            .AddInterceptors(new SearchPathInterceptor(schema))
            .Options;

        var context = new AppDbContext(options);
        return (context, context.GetService<IMigrator>());
    }

    private static string? ObterSqlState(Exception exception)
    {
        for (Exception? current = exception; current is not null; current = current.InnerException)
        {
            if (current is PostgresException postgresException)
            {
                return postgresException.SqlState;
            }
        }

        return null;
    }
}
