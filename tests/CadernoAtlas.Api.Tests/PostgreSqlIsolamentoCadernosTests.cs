using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.AnotacoesCaderno;
using CadernoAtlas.Api.Contracts.Cadernos;
using CadernoAtlas.Api.Contracts.SecoesCaderno;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Tests;

// E3.4 no banco real: a exclusão em cascata é comportamento
// do PostgreSQL, então a tentativa cruzada precisa provar que
// a subárvore inteira sobrevive, e os predicados de dois
// saltos precisam traduzir. Banco compartilhado e
// persistente: títulos únicos, asserções por id e limpeza.
[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlIsolamentoCadernosTests(
    PostgreSqlSessoesEstudoFixture fixture)
    : IAsyncLifetime
{
    private readonly HashSet<int> _cadernosCriados = [];

    private static string TituloUnico(string prefixo) =>
        $"{prefixo} {Guid.NewGuid():N}";

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        if (_cadernosCriados.Count == 0)
        {
            return;
        }

        await using var db = fixture.CreateDbContext();
        var cadernos = await db.Cadernos
            .Where(c => _cadernosCriados.Contains(c.Id))
            .ToListAsync();
        if (cadernos.Count > 0)
        {
            db.Cadernos.RemoveRange(cadernos);
            await db.SaveChangesAsync();
        }
    }

    [Fact]
    public async Task PostgreSql_ExcluirCadernoDeOutro_404_SubArvoreSobrevive()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();

        var markdown = $"# Markdown original {Guid.NewGuid():N}";
        var cadernoA = await CriarCadernoAsync(
            clientA, TituloUnico("Caderno A E3.4 PG"));
        var secaoA = await CriarSecaoAsync(
            clientA, cadernoA.Id, TituloUnico("Secao A E3.4 PG"));
        var anotacaoA = await CriarAnotacaoAsync(
            clientA, cadernoA.Id, secaoA.Id,
            TituloUnico("Anotacao A E3.4 PG"), markdown);

        using var excluir = await clientB.DeleteAsync(
            $"/api/cadernos/{cadernoA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        // Os três níveis sobrevivem no banco real, com o
        // Markdown original — não basta o 404.
        await using var db = fixture.CreateDbContext();
        var caderno = await db.Cadernos
            .AsNoTracking()
            .SingleOrDefaultAsync(c => c.Id == cadernoA.Id);
        Assert.NotNull(caderno);
        Assert.Equal(cadernoA.Titulo, caderno!.Titulo);

        var secao = await db.SecoesCaderno
            .AsNoTracking()
            .SingleOrDefaultAsync(s => s.Id == secaoA.Id);
        Assert.NotNull(secao);
        Assert.Equal(cadernoA.Id, secao!.CadernoId);
        Assert.Equal(secaoA.Titulo, secao.Titulo);

        var anotacao = await db.AnotacoesCaderno
            .AsNoTracking()
            .SingleOrDefaultAsync(a => a.Id == anotacaoA.Id);
        Assert.NotNull(anotacao);
        Assert.Equal(secaoA.Id, anotacao!.SecaoCadernoId);
        Assert.Equal(anotacaoA.Titulo, anotacao.Titulo);
        Assert.Equal(markdown, anotacao.ConteudoMarkdown);

        // Controle positivo: A lê a anotação com o Markdown.
        var leitura = await clientA.GetFromJsonAsync<
            AnotacaoCadernoResponse>(
            $"/api/cadernos/{cadernoA.Id}/secoes/{secaoA.Id}" +
            $"/anotacoes/{anotacaoA.Id}");
        Assert.Equal(markdown, leitura!.ConteudoMarkdown);
    }

    [Fact]
    public async Task PostgreSql_CriarFilhoNaCadeiaDeOutro_404_SemLinhas()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();

        var cadernoA = await CriarCadernoAsync(
            clientA, TituloUnico("Caderno A filhos E3.4 PG"));
        var secaoA = await CriarSecaoAsync(
            clientA, cadernoA.Id,
            TituloUnico("Secao A filhos E3.4 PG"));
        var tituloSecaoIntrusa = TituloUnico("Secao intrusa E3.4 PG");
        var tituloAnotacaoIntrusa =
            TituloUnico("Anotacao intrusa E3.4 PG");

        using var criarSecao = await clientB.PostAsJsonAsync(
            $"/api/cadernos/{cadernoA.Id}/secoes",
            new CriarSecaoCadernoRequest
            {
                Titulo = tituloSecaoIntrusa
            });
        Assert.Equal(
            HttpStatusCode.NotFound, criarSecao.StatusCode);

        using var criarAnotacao = await clientB.PostAsJsonAsync(
            $"/api/cadernos/{cadernoA.Id}/secoes/{secaoA.Id}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = tituloAnotacaoIntrusa,
                ConteudoMarkdown = "# Intrusa"
            });
        Assert.Equal(
            HttpStatusCode.NotFound, criarAnotacao.StatusCode);

        // Nenhuma linha criada: a FK real nem é alcançada.
        await using var db = fixture.CreateDbContext();
        Assert.False(await db.SecoesCaderno.AnyAsync(
            s => s.Titulo == tituloSecaoIntrusa));
        Assert.False(await db.AnotacoesCaderno.AnyAsync(
            a => a.Titulo == tituloAnotacaoIntrusa));
        Assert.Equal(
            1,
            await db.SecoesCaderno.CountAsync(
                s => s.CadernoId == cadernoA.Id));
    }

    private async Task<CadernoResponse> CriarCadernoAsync(
        HttpClient client, string titulo)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/cadernos",
            new CriarCadernoRequest { Titulo = titulo });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var caderno = await resposta.Content
            .ReadFromJsonAsync<CadernoResponse>();
        Assert.NotNull(caderno);
        _cadernosCriados.Add(caderno!.Id);
        return caderno;
    }

    private static async Task<SecaoCadernoResponse> CriarSecaoAsync(
        HttpClient client, int cadernoId, string titulo)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/cadernos/{cadernoId}/secoes",
            new CriarSecaoCadernoRequest { Titulo = titulo });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var secao = await resposta.Content
            .ReadFromJsonAsync<SecaoCadernoResponse>();
        Assert.NotNull(secao);
        return secao!;
    }

    private static async Task<AnotacaoCadernoResponse>
        CriarAnotacaoAsync(
            HttpClient client,
            int cadernoId,
            int secaoId,
            string titulo,
            string conteudoMarkdown)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = titulo,
                ConteudoMarkdown = conteudoMarkdown
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var anotacao = await resposta.Content
            .ReadFromJsonAsync<AnotacaoCadernoResponse>();
        Assert.NotNull(anotacao);
        return anotacao!;
    }
}
