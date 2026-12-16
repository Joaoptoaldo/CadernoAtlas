using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace CadernoAtlas.Api.Tests;

[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlSecoesAnotacoesCadernoTests(
    PostgreSqlSessoesEstudoFixture fixture)
{
    [Fact]
    public async Task Migration_CriaTabelasIndicesECascata()
    {
        await using var dbContext = fixture.CreateDbContext();

        var indices = await dbContext.Database
            .SqlQuery<string>(
                $"""
                SELECT indexname AS "Value"
                FROM pg_indexes
                WHERE indexname IN (
                    'IX_SecoesCaderno_CadernoId_Titulo',
                    'IX_AnotacoesCaderno_SecaoCadernoId_AtualizadoEm')
                """)
            .ToListAsync();

        Assert.Contains(
            "IX_SecoesCaderno_CadernoId_Titulo", indices);
        Assert.Contains(
            "IX_AnotacoesCaderno_SecaoCadernoId_AtualizadoEm", indices);

        var agora = DateTime.UtcNow;
        var caderno = new Caderno
        {
            UsuarioId = fixture.UsuarioIdTeste,
            Titulo = $"Caderno cascata {Guid.NewGuid():N}",
            CriadoEm = agora
        };
        var secao = new SecaoCaderno
        {
            Caderno = caderno,
            Titulo = "Banco de Dados",
            CriadoEm = agora,
            AtualizadoEm = agora
        };
        var anotacao = new AnotacaoCaderno
        {
            SecaoCaderno = secao,
            Titulo = "Normalização",
            ConteudoMarkdown = "# Normalização",
            CriadoEm = agora,
            AtualizadoEm = agora
        };

        dbContext.AnotacoesCaderno.Add(anotacao);
        await dbContext.SaveChangesAsync();

        var cadernoId = caderno.Id;
        var secaoId = secao.Id;
        var anotacaoId = anotacao.Id;

        dbContext.Cadernos.Remove(caderno);
        await dbContext.SaveChangesAsync();

        Assert.False(await dbContext.Cadernos
            .AnyAsync(c => c.Id == cadernoId));
        Assert.False(await dbContext.SecoesCaderno
            .AnyAsync(s => s.Id == secaoId));
        Assert.False(await dbContext.AnotacoesCaderno
            .AnyAsync(a => a.Id == anotacaoId));
    }

    [Fact]
    public async Task Secao_ComCadernoInexistente_ViolaChaveEstrangeira()
    {
        await using var dbContext = fixture.CreateDbContext();

        dbContext.SecoesCaderno.Add(new SecaoCaderno
        {
            CadernoId = int.MaxValue,
            Titulo = "Órfã",
            CriadoEm = DateTime.UtcNow,
            AtualizadoEm = DateTime.UtcNow
        });

        var excecao = await Assert.ThrowsAsync<DbUpdateException>(
            () => dbContext.SaveChangesAsync());

        var postgres = Assert.IsType<PostgresException>(
            excecao.InnerException);
        Assert.Equal("23503", postgres.SqlState);
    }
}
