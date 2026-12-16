using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.Concursos;
using CadernoAtlas.Api.Contracts.DisciplinasEdital;
using CadernoAtlas.Api.Contracts.TopicosEdital;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Tests;

// E3.5 no banco real: a exclusão em cascata é comportamento
// do PostgreSQL, então a tentativa cruzada precisa provar que
// a subárvore inteira sobrevive, e os predicados de dois
// saltos precisam traduzir. Banco compartilhado e
// persistente: títulos únicos, asserções por id e limpeza.
[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlIsolamentoConcursosTests(
    PostgreSqlSessoesEstudoFixture fixture)
    : IAsyncLifetime
{
    private readonly HashSet<int> _concursosCriados = [];

    private static string TituloUnico(string prefixo) =>
        $"{prefixo} {Guid.NewGuid():N}";

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        if (_concursosCriados.Count == 0)
        {
            return;
        }

        await using var db = fixture.CreateDbContext();
        var concursos = await db.Concursos
            .Where(c => _concursosCriados.Contains(c.Id))
            .ToListAsync();
        if (concursos.Count > 0)
        {
            db.Concursos.RemoveRange(concursos);
            await db.SaveChangesAsync();
        }
    }

    [Fact]
    public async Task PostgreSql_ExcluirConcursoDeOutro_404_SubArvoreSobrevive()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();

        var concursoA = await CriarConcursoAsync(
            clientA, TituloUnico("Concurso A E3.5 PG"));
        var disciplinaA = await CriarDisciplinaAsync(
            clientA, concursoA.Id,
            TituloUnico("Disciplina A E3.5 PG"));
        var topicoA = await CriarTopicoAsync(
            clientA, concursoA.Id, disciplinaA.Id,
            TituloUnico("Topico A E3.5 PG"), null);
        var subtopicoA = await CriarTopicoAsync(
            clientA, concursoA.Id, disciplinaA.Id,
            TituloUnico("Subtopico A E3.5 PG"), topicoA.Id);

        using var excluir = await clientB.DeleteAsync(
            $"/api/concursos/{concursoA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        // Todos os níveis sobrevivem no banco real — não
        // basta o 404.
        await using var db = fixture.CreateDbContext();
        var concurso = await db.Concursos
            .AsNoTracking()
            .SingleOrDefaultAsync(c => c.Id == concursoA.Id);
        Assert.NotNull(concurso);
        Assert.Equal(concursoA.Nome, concurso!.Nome);

        var disciplina = await db.DisciplinasEdital
            .AsNoTracking()
            .SingleOrDefaultAsync(d => d.Id == disciplinaA.Id);
        Assert.NotNull(disciplina);
        Assert.Equal(concursoA.Id, disciplina!.ConcursoId);
        Assert.Equal(disciplinaA.Nome, disciplina.Nome);

        var topico = await db.TopicosEdital
            .AsNoTracking()
            .SingleOrDefaultAsync(t => t.Id == topicoA.Id);
        Assert.NotNull(topico);
        Assert.Equal(disciplinaA.Id, topico!.DisciplinaEditalId);
        Assert.Equal(topicoA.Descricao, topico.Descricao);

        var subtopico = await db.TopicosEdital
            .AsNoTracking()
            .SingleOrDefaultAsync(t => t.Id == subtopicoA.Id);
        Assert.NotNull(subtopico);
        Assert.Equal(topicoA.Id, subtopico!.TopicoPaiId);
        Assert.Equal(subtopicoA.Descricao, subtopico.Descricao);

        // Controle positivo: A lê o subtópico pela cadeia.
        var leitura = await clientA.GetFromJsonAsync<
            TopicoEditalResponse>(
            $"/api/concursos/{concursoA.Id}" +
            $"/disciplinas/{disciplinaA.Id}" +
            $"/topicos/{subtopicoA.Id}");
        Assert.Equal(topicoA.Id, leitura!.TopicoPaiId);
    }

    [Fact]
    public async Task PostgreSql_CriarFilhoNaCadeiaDeOutro_404_SemLinhas()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();

        var concursoA = await CriarConcursoAsync(
            clientA, TituloUnico("Concurso A filhos E3.5 PG"));
        var disciplinaA = await CriarDisciplinaAsync(
            clientA, concursoA.Id,
            TituloUnico("Disciplina A filhos E3.5 PG"));
        var nomeDisciplinaIntrusa =
            TituloUnico("Disciplina intrusa E3.5 PG");
        var descricaoTopicoIntruso =
            TituloUnico("Topico intruso E3.5 PG");

        using var criarDisciplina = await clientB.PostAsJsonAsync(
            $"/api/concursos/{concursoA.Id}/disciplinas",
            new CriarDisciplinaEditalRequest
            {
                Nome = nomeDisciplinaIntrusa,
                Ordem = 99
            });
        Assert.Equal(
            HttpStatusCode.NotFound, criarDisciplina.StatusCode);

        using var criarTopico = await clientB.PostAsJsonAsync(
            $"/api/concursos/{concursoA.Id}" +
            $"/disciplinas/{disciplinaA.Id}/topicos",
            new CriarTopicoEditalRequest
            {
                Descricao = descricaoTopicoIntruso,
                Ordem = 99
            });
        Assert.Equal(
            HttpStatusCode.NotFound, criarTopico.StatusCode);

        // Nenhuma linha criada: a FK real nem é alcançada.
        await using var db = fixture.CreateDbContext();
        Assert.False(await db.DisciplinasEdital.AnyAsync(
            d => d.Nome == nomeDisciplinaIntrusa));
        Assert.False(await db.TopicosEdital.AnyAsync(
            t => t.Descricao == descricaoTopicoIntruso));
        Assert.Equal(
            1,
            await db.DisciplinasEdital.CountAsync(
                d => d.ConcursoId == concursoA.Id));
    }

    private async Task<ConcursoResponse> CriarConcursoAsync(
        HttpClient client, string nome)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/concursos",
            new CriarConcursoRequest
            {
                Nome = nome,
                Orgao = "Orgao de teste"
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var concurso = await resposta.Content
            .ReadFromJsonAsync<ConcursoResponse>();
        Assert.NotNull(concurso);
        _concursosCriados.Add(concurso!.Id);
        return concurso;
    }

    private static async Task<DisciplinaEditalResponse>
        CriarDisciplinaAsync(
            HttpClient client, int concursoId, string nome)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/concursos/{concursoId}/disciplinas",
            new CriarDisciplinaEditalRequest
            {
                Nome = nome,
                Ordem = 1
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var disciplina = await resposta.Content
            .ReadFromJsonAsync<DisciplinaEditalResponse>();
        Assert.NotNull(disciplina);
        return disciplina!;
    }

    private static async Task<TopicoEditalResponse> CriarTopicoAsync(
        HttpClient client,
        int concursoId,
        int disciplinaId,
        string descricao,
        int? topicoPaiId)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/concursos/{concursoId}" +
            $"/disciplinas/{disciplinaId}/topicos",
            new CriarTopicoEditalRequest
            {
                Descricao = descricao,
                Ordem = 1,
                TopicoPaiId = topicoPaiId
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var topico = await resposta.Content
            .ReadFromJsonAsync<TopicoEditalResponse>();
        Assert.NotNull(topico);
        return topico!;
    }
}
