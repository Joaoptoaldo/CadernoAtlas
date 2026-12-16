using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using System.Data.Common;

namespace CadernoAtlas.Api.Tests;

[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlUsuarioIdMigrationTests(
    PostgreSqlSessoesEstudoFixture fixture)
{
    private static readonly string[] TabelasProprietarias =
    [
        "DemandasAcademicas",
        "SessoesEstudo",
        "DisponibilidadesEstudo",
        "Cadernos",
        "Concursos",
        "ConcursosOrigensExternas"
    ];

    [Fact]
    public async Task Migration_AdicionarUsuarioIdAnulavel_ColunasAnulaveisEFksRestrict()
    {
        var schema = $"test_migration_{Guid.NewGuid():N}";
        var builder = new NpgsqlConnectionStringBuilder(fixture.ConnectionString)
        {
            SearchPath = schema
        };
        var schemaConnectionString = builder.ConnectionString;

        await using var adminConn = new NpgsqlConnection(schemaConnectionString);
        await adminConn.OpenAsync();

        try
        {
            await using (var cmd = adminConn.CreateCommand())
            {
                cmd.CommandText = $@"CREATE SCHEMA IF NOT EXISTS ""{schema}""";
                await cmd.ExecuteNonQueryAsync();
            }

            var (ctxMigrator, migrator) =
                GetContextAndMigrator(schemaConnectionString, schema);

            try
            {
                await migrator.MigrateAsync(
                    "20261216032417_AdicionarUsuarioIdAnulavel");

                // As seis colunas existem e são anuláveis.
                await using (var conn = new NpgsqlConnection(schemaConnectionString))
                {
                    await conn.OpenAsync();
                    foreach (var tabela in TabelasProprietarias)
                    {
                        await using var cmd = conn.CreateCommand();
                        cmd.CommandText = @"
                            SELECT is_nullable FROM information_schema.columns
                            WHERE table_schema = @schema
                              AND table_name = @tabela
                              AND column_name = 'UsuarioId'";
                        cmd.Parameters.AddWithValue("schema", schema);
                        cmd.Parameters.AddWithValue("tabela", tabela);
                        var anulavel = await cmd.ExecuteScalarAsync();
                        Assert.Equal("YES", anulavel);
                    }
                }

                var options = new DbContextOptionsBuilder<AppDbContext>()
                    .UseNpgsql(schemaConnectionString)
                    .Options;

                // Registro sem proprietário era aceito na transição
                // (SQL bruto: o modelo atual já exige UsuarioId).
                await using (var conn = new NpgsqlConnection(
                    schemaConnectionString))
                {
                    await conn.OpenAsync();
                    await using var cmd = conn.CreateCommand();
                    cmd.CommandText = """
                        INSERT INTO "Cadernos" ("Titulo", "CriadoEm", "UsuarioId")
                        VALUES ('Sem dono', now(), NULL)
                        """;
                    await cmd.ExecuteNonQueryAsync();
                }

                // Proprietário inexistente é rejeitado pela FK.
                await using (var ctx = new AppDbContext(options))
                {
                    ctx.Cadernos.Add(new Caderno
                    {
                        Titulo = "Dono inexistente",
                        UsuarioId = Guid.NewGuid()
                    });

                    var excecao = await Assert.ThrowsAsync<DbUpdateException>(
                        () => ctx.SaveChangesAsync());
                    Assert.Equal("23503", ObterSqlState(excecao));
                }

                // Excluir usuário com registros é bloqueado (RESTRICT).
                Guid usuarioId;
                await using (var ctx = new AppDbContext(options))
                {
                    var usuario = new Usuario
                    {
                        UserName = "dono@cadernoatlas.local",
                        NormalizedUserName = "DONO@CADERNOATLAS.LOCAL",
                        Email = "dono@cadernoatlas.local",
                        NormalizedEmail = "DONO@CADERNOATLAS.LOCAL",
                        EmailConfirmed = true
                    };
                    ctx.Users.Add(usuario);
                    await ctx.SaveChangesAsync();
                    usuarioId = usuario.Id;

                    ctx.Cadernos.Add(new Caderno
                    {
                        Titulo = "Com dono",
                        UsuarioId = usuarioId
                    });
                    await ctx.SaveChangesAsync();
                }

                await using (var ctx = new AppDbContext(options))
                {
                    var usuario = await ctx.Users.SingleAsync(
                        u => u.Id == usuarioId);
                    ctx.Users.Remove(usuario);

                    var excecao = await Assert.ThrowsAsync<DbUpdateException>(
                        () => ctx.SaveChangesAsync());
                    Assert.Equal("23503", ObterSqlState(excecao));
                }
            }
            finally
            {
                await ctxMigrator.DisposeAsync();
            }
        }
        finally
        {
            await using var cleanup = new NpgsqlConnection(fixture.ConnectionString);
            await cleanup.OpenAsync();
            await using var cmd = cleanup.CreateCommand();
            cmd.CommandText = $@"DROP SCHEMA IF EXISTS ""{schema}"" CASCADE";
            await cmd.ExecuteNonQueryAsync();
        }
    }

    private static string? ObterSqlState(DbUpdateException excecao)
    {
        for (Exception? atual = excecao; atual is not null; atual = atual.InnerException)
        {
            if (atual is PostgresException postgres)
            {
                return postgres.SqlState;
            }
        }

        return null;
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

    private static (AppDbContext, IMigrator) GetContextAndMigrator(
        string connectionString, string schema)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(connectionString)
            .AddInterceptors(new SearchPathInterceptor(schema))
            .Options;
        var context = new AppDbContext(options);
        var migrator = context.GetService<IMigrator>();
        return (context, migrator);
    }
}
