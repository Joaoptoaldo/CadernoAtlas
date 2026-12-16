using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.DemandasAcademicas;
using CadernoAtlas.Api.Contracts.TarefasDemanda;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Tests;

// E3.1 no banco real: os predicados via navegação
// (tarefa.DemandaAcademica.UsuarioId) precisam traduzir no
// PostgreSQL, e a renumeração cruzada não pode tocar a lista
// de A. Banco compartilhado e persistente: títulos únicos,
// asserções por id e limpeza dos registros criados.
[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlIsolamentoDemandasTarefasTests(
    PostgreSqlSessoesEstudoFixture fixture)
    : IAsyncLifetime
{
    private readonly HashSet<int> _demandasCriadas = [];

    private static string TituloUnico(string prefixo) =>
        $"{prefixo} {Guid.NewGuid():N}";

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        if (_demandasCriadas.Count == 0)
        {
            return;
        }

        await using var db = fixture.CreateDbContext();
        var demandas = await db.DemandasAcademicas
            .Where(d => _demandasCriadas.Contains(d.Id))
            .ToListAsync();
        if (demandas.Count > 0)
        {
            db.DemandasAcademicas.RemoveRange(demandas);
            await db.SaveChangesAsync();
        }
    }

    [Fact]
    public async Task PostgreSql_ListarEObter_OutroDono_404()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();

        var demandaA = await CriarDemandaAsync(
            clientA, TituloUnico("Demanda A E3.1 PG"));
        var tarefaA = await CriarTarefaAsync(
            clientA, demandaA.Id, TituloUnico("Tarefa A E3.1 PG"));
        var demandaB = await CriarDemandaAsync(
            clientB, TituloUnico("Demanda B E3.1 PG"));

        // Listas de B contêm a própria e não a de A (asserção
        // por id; o banco tem registros de outras execuções).
        var listaB = await clientB.GetFromJsonAsync<
            List<DemandaAcademicaResponse>>("/api/demandas-academicas");
        Assert.NotNull(listaB);
        Assert.Contains(listaB!, d => d.Id == demandaB.Id);
        Assert.DoesNotContain(listaB!, d => d.Id == demandaA.Id);

        var priorizadasB = await clientB.GetFromJsonAsync<
            List<DemandaAcademicaPrioridadeResponse>>(
            "/api/demandas-academicas/priorizadas");
        Assert.NotNull(priorizadasB);
        Assert.Contains(
            priorizadasB!, p => p.Demanda.Id == demandaB.Id);
        Assert.DoesNotContain(
            priorizadasB!, p => p.Demanda.Id == demandaA.Id);

        using var obterDemanda = await clientB.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, obterDemanda.StatusCode);

        using var listarTarefas = await clientB.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas");
        Assert.Equal(HttpStatusCode.NotFound, listarTarefas.StatusCode);

        using var obterTarefa = await clientB.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}" +
            $"/tarefas/{tarefaA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, obterTarefa.StatusCode);

        // Controle positivo: A lê os próprios registros.
        using var proprio = await clientA.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}");
        Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);
    }

    [Fact]
    public async Task PostgreSql_ReordenarEExcluir_OutroDono_404_OrdemIntacta()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();

        var demandaA = await CriarDemandaAsync(
            clientA, TituloUnico("Demanda A reordenar E3.1 PG"));
        var tarefa1 = await CriarTarefaAsync(
            clientA, demandaA.Id, TituloUnico("Primeira E3.1 PG"));
        var tarefa2 = await CriarTarefaAsync(
            clientA, demandaA.Id, TituloUnico("Segunda E3.1 PG"));
        var tarefa3 = await CriarTarefaAsync(
            clientA, demandaA.Id, TituloUnico("Terceira E3.1 PG"));

        using var reordenar = await clientB.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaA.Id}" +
            $"/tarefas/{tarefa1.Id}",
            new AtualizarTarefaDemandaRequest
            {
                Titulo = TituloUnico("Alterada por B E3.1 PG"),
                Ordem = 2,
                Situacao = CadernoAtlas.Api.Models
                    .SituacaoTarefaDemanda.Concluida
            });
        Assert.Equal(HttpStatusCode.NotFound, reordenar.StatusCode);

        using var excluir = await clientB.DeleteAsync(
            $"/api/demandas-academicas/{demandaA.Id}" +
            $"/tarefas/{tarefa1.Id}");
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        // Ordem e títulos de A intactos no banco real, por id.
        await using var db = fixture.CreateDbContext();
        var tarefas = await db.TarefasDemanda
            .AsNoTracking()
            .Where(t => t.DemandaAcademicaId == demandaA.Id)
            .OrderBy(t => t.Ordem)
            .ToListAsync();
        Assert.Equal(
            [tarefa1.Id, tarefa2.Id, tarefa3.Id],
            tarefas.Select(t => t.Id).ToArray());
        Assert.Equal(
            [0, 1, 2], tarefas.Select(t => t.Ordem).ToArray());
        Assert.Equal(tarefa1.Titulo, tarefas[0].Titulo);
    }

    private async Task<DemandaAcademicaResponse> CriarDemandaAsync(
        HttpClient client, string titulo)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/demandas-academicas",
            new CriarDemandaAcademicaRequest { Titulo = titulo });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var demanda = await resposta.Content
            .ReadFromJsonAsync<DemandaAcademicaResponse>();
        Assert.NotNull(demanda);
        _demandasCriadas.Add(demanda!.Id);
        return demanda;
    }

    private static async Task<TarefaDemandaResponse> CriarTarefaAsync(
        HttpClient client, int demandaId, string titulo)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/demandas-academicas/{demandaId}/tarefas",
            new CriarTarefaDemandaRequest { Titulo = titulo });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var tarefa = await resposta.Content
            .ReadFromJsonAsync<TarefaDemandaResponse>();
        Assert.NotNull(tarefa);
        return tarefa!;
    }
}
