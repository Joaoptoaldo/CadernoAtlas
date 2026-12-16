using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.DemandasAcademicas;
using CadernoAtlas.Api.Contracts.TarefasDemanda;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// E3.1: isolamento de demandas e tarefas. A é o dono, B é o
// terceiro autenticado; registro de outro dono responde 404
// indistinguível de inexistente e nenhum efeito colateral
// atinge os registros de A.
public sealed class IsolamentoDemandasTarefasTests
{
    private const int IdInexistente = 999999;

    [Fact]
    public async Task Listar_SoRetornaProprias()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A listagem",
            tipo: TipoDemandaAcademica.Prova,
            importancia: ImportanciaDemandaAcademica.Alta,
            prazo: new DateOnly(2026, 12, 20));
        var demandaB = await CriarDemandaAsync(
            clientB, "Demanda de B listagem",
            tipo: TipoDemandaAcademica.Prova,
            importancia: ImportanciaDemandaAcademica.Alta,
            prazo: new DateOnly(2026, 12, 20));

        var listaB = await clientB.GetFromJsonAsync<
            List<DemandaAcademicaResponse>>("/api/demandas-academicas");
        Assert.NotNull(listaB);
        Assert.Contains(listaB!, d => d.Id == demandaB.Id);
        Assert.DoesNotContain(listaB!, d => d.Id == demandaA.Id);

        // Com filtros combinados que casariam com a demanda de A,
        // B continua vendo só a própria.
        var filtradaB = await clientB.GetFromJsonAsync<
            List<DemandaAcademicaResponse>>(
            "/api/demandas-academicas?situacao=0&tipo=0" +
            "&importancia=2&prazoAte=2026-12-31");
        Assert.NotNull(filtradaB);
        Assert.Contains(filtradaB!, d => d.Id == demandaB.Id);
        Assert.DoesNotContain(filtradaB!, d => d.Id == demandaA.Id);

        var listaA = await clientA.GetFromJsonAsync<
            List<DemandaAcademicaResponse>>("/api/demandas-academicas");
        Assert.NotNull(listaA);
        Assert.Contains(listaA!, d => d.Id == demandaA.Id);
        Assert.DoesNotContain(listaA!, d => d.Id == demandaB.Id);
    }

    [Fact]
    public async Task ListarPriorizadas_SoProprias_SemDeslocarOrdem()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaB = await CriarDemandaAsync(
            clientB, "Demanda priorizada de B",
            importancia: ImportanciaDemandaAcademica.Media,
            prazo: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(30)));

        var antes = await clientB.GetFromJsonAsync<
            List<DemandaAcademicaPrioridadeResponse>>(
            "/api/demandas-academicas/priorizadas");
        Assert.NotNull(antes);
        var posicaoAntes = antes!.FindIndex(
            p => p.Demanda.Id == demandaB.Id);
        Assert.True(posicaoAntes >= 0);

        // Demanda atrasada e importante de A não aparece nem
        // desloca a posição/justificativa da de B.
        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda atrasada de A",
            importancia: ImportanciaDemandaAcademica.Alta,
            prazo: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-10)));

        var depois = await clientB.GetFromJsonAsync<
            List<DemandaAcademicaPrioridadeResponse>>(
            "/api/demandas-academicas/priorizadas");
        Assert.NotNull(depois);
        Assert.DoesNotContain(
            depois!, p => p.Demanda.Id == demandaA.Id);
        Assert.Equal(
            posicaoAntes,
            depois!.FindIndex(p => p.Demanda.Id == demandaB.Id));
        Assert.Equal(
            antes[posicaoAntes].Justificativa,
            depois[posicaoAntes].Justificativa);
    }

    [Fact]
    public async Task ObterPorId_OutroDono_404IgualInexistente()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A obter");

        using var cruzado = await clientB.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}");
        using var inexistente = await clientB.GetAsync(
            $"/api/demandas-academicas/{IdInexistente}");
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, inexistente.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, cruzado);

        using var proprio = await clientA.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}");
        Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);
    }

    [Fact]
    public async Task Atualizar_OutroDono_404_DemandaIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A atualizar");

        using var cruzado = await clientB.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaA.Id}",
            new AtualizarDemandaAcademicaRequest
            {
                Titulo = "Titulo alterado por B",
                Situacao = SituacaoDemandaAcademica.Cancelada
            });
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        var persistida = await db.DemandasAcademicas
            .SingleAsync(d => d.Id == demandaA.Id);
        Assert.Equal("Demanda de A atualizar", persistida.Titulo);
        Assert.Equal(
            SituacaoDemandaAcademica.Pendente, persistida.Situacao);
        Assert.Equal(factory.UsuarioIdTeste, persistida.UsuarioId);
    }

    [Fact]
    public async Task Atualizar_ConcluirComTarefaPendente_OutroDono_404Nunca400()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A concluir");
        await CriarTarefaAsync(clientA, demandaA.Id, "Tarefa pendente");

        var request = new AtualizarDemandaAcademicaRequest
        {
            Titulo = "Demanda de A concluir",
            Situacao = SituacaoDemandaAcademica.Concluida
        };

        using var cruzado = await clientB.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaA.Id}", request);
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);

        // Controle: para o dono, o 400 atual permanece.
        using var proprio = await clientA.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaA.Id}", request);
        Assert.Equal(HttpStatusCode.BadRequest, proprio.StatusCode);
    }

    [Fact]
    public async Task ListarTarefas_DemandaDeOutro_404NaoListaVazia()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A tarefas");
        await CriarTarefaAsync(clientA, demandaA.Id, "Tarefa um");
        await CriarTarefaAsync(clientA, demandaA.Id, "Tarefa dois");

        using var cruzado = await clientB.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas");
        using var inexistente = await clientB.GetAsync(
            $"/api/demandas-academicas/{IdInexistente}/tarefas");
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, cruzado);

        var tarefasA = await clientA.GetFromJsonAsync<
            List<TarefaDemandaResponse>>(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas");
        Assert.NotNull(tarefasA);
        Assert.Equal(2, tarefasA!.Count);
        Assert.Equal([0, 1], tarefasA.Select(t => t.Ordem).ToArray());
    }

    [Fact]
    public async Task ObterTarefa_OutroDono_404()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A obter tarefa");
        var tarefaA = await CriarTarefaAsync(
            clientA, demandaA.Id, "Tarefa de A");
        var demandaB = await CriarDemandaAsync(
            clientB, "Demanda de B obter tarefa");
        var tarefaB = await CriarTarefaAsync(
            clientB, demandaB.Id, "Tarefa de B");

        // Cruzado direto e combinações mistas de IDs.
        foreach (var (demandaId, tarefaId) in new[]
        {
            (demandaA.Id, tarefaA.Id),
            (demandaB.Id, tarefaA.Id),
            (demandaA.Id, tarefaB.Id)
        })
        {
            using var resposta = await clientB.GetAsync(
                $"/api/demandas-academicas/{demandaId}/tarefas/{tarefaId}");
            Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
        }

        using var proprio = await clientA.GetAsync(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas/{tarefaA.Id}");
        Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);
    }

    [Fact]
    public async Task CriarTarefa_DemandaDeOutro_404AtivaETerminal()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaAtivaA = await CriarDemandaAsync(
            clientA, "Demanda ativa de A");
        await CriarTarefaAsync(
            clientA, demandaAtivaA.Id, "Tarefa existente");
        var demandaTerminalA = await CriarDemandaTerminalAsync(
            clientA, "Demanda terminal de A");

        var request = new CriarTarefaDemandaRequest
        {
            Titulo = "Tarefa intrusa de B"
        };

        using var ativa = await clientB.PostAsJsonAsync(
            $"/api/demandas-academicas/{demandaAtivaA.Id}/tarefas",
            request);
        Assert.Equal(HttpStatusCode.NotFound, ativa.StatusCode);

        // Demanda terminal de outro dono: 404, nunca 409.
        using var terminal = await clientB.PostAsJsonAsync(
            $"/api/demandas-academicas/{demandaTerminalA.Id}/tarefas",
            request);
        Assert.Equal(HttpStatusCode.NotFound, terminal.StatusCode);

        // Controle: para o dono, o 409 atual permanece.
        using var proprio = await clientA.PostAsJsonAsync(
            $"/api/demandas-academicas/{demandaTerminalA.Id}/tarefas",
            request);
        Assert.Equal(HttpStatusCode.Conflict, proprio.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        Assert.False(await db.TarefasDemanda.AnyAsync(
            t => t.Titulo == "Tarefa intrusa de B"));
    }

    [Fact]
    public async Task AtualizarTarefa_OutroDono_404_OrdemIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A reordenar");
        var tarefa1 = await CriarTarefaAsync(
            clientA, demandaA.Id, "Primeira");
        await CriarTarefaAsync(clientA, demandaA.Id, "Segunda");
        await CriarTarefaAsync(clientA, demandaA.Id, "Terceira");
        var demandaTerminalA = await CriarDemandaTerminalAsync(
            clientA, "Demanda terminal reordenar");
        var tarefaTerminal = await SemearTarefaAsync(
            factory, demandaTerminalA.Id, "Tarefa terminal");

        var request = new AtualizarTarefaDemandaRequest
        {
            Titulo = "Alterada por B",
            Ordem = 2,
            Situacao = SituacaoTarefaDemanda.Concluida
        };

        using var cruzado = await clientB.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas/{tarefa1.Id}",
            request);
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);

        // Demanda terminal de outro dono: 404, nunca 409.
        using var terminal = await clientB.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaTerminalA.Id}" +
            $"/tarefas/{tarefaTerminal.Id}",
            request);
        Assert.Equal(HttpStatusCode.NotFound, terminal.StatusCode);

        var tarefasA = await clientA.GetFromJsonAsync<
            List<TarefaDemandaResponse>>(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas");
        Assert.NotNull(tarefasA);
        Assert.Equal(
            ["Primeira", "Segunda", "Terceira"],
            tarefasA!.Select(t => t.Titulo).ToArray());
        Assert.Equal(
            [0, 1, 2], tarefasA.Select(t => t.Ordem).ToArray());
        Assert.All(
            tarefasA,
            t => Assert.Equal(
                SituacaoTarefaDemanda.Pendente, t.Situacao));
    }

    [Fact]
    public async Task ExcluirTarefa_OutroDono_404_ListaIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaA = await CriarDemandaAsync(
            clientA, "Demanda de A excluir tarefa");
        var tarefa1 = await CriarTarefaAsync(
            clientA, demandaA.Id, "Primeira");
        await CriarTarefaAsync(clientA, demandaA.Id, "Segunda");
        var demandaTerminalA = await CriarDemandaTerminalAsync(
            clientA, "Demanda terminal excluir");
        var tarefaTerminal = await SemearTarefaAsync(
            factory, demandaTerminalA.Id, "Tarefa terminal");

        using var cruzado = await clientB.DeleteAsync(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas/{tarefa1.Id}");
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);

        // Demanda terminal de outro dono: 404, nunca 409.
        using var terminal = await clientB.DeleteAsync(
            $"/api/demandas-academicas/{demandaTerminalA.Id}" +
            $"/tarefas/{tarefaTerminal.Id}");
        Assert.Equal(HttpStatusCode.NotFound, terminal.StatusCode);

        var tarefasA = await clientA.GetFromJsonAsync<
            List<TarefaDemandaResponse>>(
            $"/api/demandas-academicas/{demandaA.Id}/tarefas");
        Assert.NotNull(tarefasA);
        Assert.Equal(
            ["Primeira", "Segunda"],
            tarefasA!.Select(t => t.Titulo).ToArray());
        Assert.Equal([0, 1], tarefasA.Select(t => t.Ordem).ToArray());
    }

    [Fact]
    public async Task MesmoTitulo_EntreUsuarios_SemConflito()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        // Regressão: não há unicidade de título; o mesmo título
        // para A e B não gera 409 para nenhum dos dois.
        var demandaA = await CriarDemandaAsync(
            clientA, "Titulo compartilhado");
        var demandaB = await CriarDemandaAsync(
            clientB, "Titulo compartilhado");
        Assert.NotEqual(demandaA.Id, demandaB.Id);

        await CriarTarefaAsync(
            clientA, demandaA.Id, "Tarefa compartilhada");
        var tarefaB = await CriarTarefaAsync(
            clientB, demandaB.Id, "Tarefa compartilhada");
        Assert.Equal(0, tarefaB.Ordem);
    }

    // Mesmo código e mesmo corpo, exceto o traceId que o
    // ASP.NET Core gera por requisição.
    private static async Task AssertCorpos404IguaisAsync(
        HttpResponseMessage inexistente,
        HttpResponseMessage cruzado)
    {
        static async Task<string> NormalizarAsync(
            HttpResponseMessage resposta)
        {
            var corpo = await resposta.Content.ReadAsStringAsync();
            using var documento = JsonDocument.Parse(corpo);
            var campos = documento.RootElement
                .EnumerateObject()
                .Where(campo => campo.Name != "traceId")
                .Select(campo => $"{campo.Name}={campo.Value}");
            return string.Join(";", campos);
        }

        Assert.Equal(
            await NormalizarAsync(inexistente),
            await NormalizarAsync(cruzado));
    }

    private static async Task<DemandaAcademicaResponse> CriarDemandaAsync(
        HttpClient client,
        string titulo,
        TipoDemandaAcademica tipo = TipoDemandaAcademica.Outro,
        ImportanciaDemandaAcademica importancia =
            ImportanciaDemandaAcademica.Media,
        DateOnly? prazo = null)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/demandas-academicas",
            new CriarDemandaAcademicaRequest
            {
                Titulo = titulo,
                Tipo = tipo,
                Importancia = importancia,
                Prazo = prazo
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var demanda = await resposta.Content
            .ReadFromJsonAsync<DemandaAcademicaResponse>();
        Assert.NotNull(demanda);
        return demanda!;
    }

    private static async Task<DemandaAcademicaResponse>
        CriarDemandaTerminalAsync(HttpClient client, string titulo)
    {
        var demanda = await CriarDemandaAsync(client, titulo);
        using var resposta = await client.PutAsJsonAsync(
            $"/api/demandas-academicas/{demanda.Id}",
            new AtualizarDemandaAcademicaRequest
            {
                Titulo = titulo,
                Situacao = SituacaoDemandaAcademica.Concluida
            });
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        return demanda;
    }

    private static async Task<TarefaDemandaResponse> CriarTarefaAsync(
        HttpClient client,
        int demandaId,
        string titulo)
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

    // Tarefa em demanda já terminal não nasce via API (409);
    // semear direto é o caminho do cenário.
    private static async Task<TarefaDemanda> SemearTarefaAsync(
        CustomWebApplicationFactory factory,
        int demandaId,
        string titulo)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        var tarefa = new TarefaDemanda
        {
            DemandaAcademicaId = demandaId,
            Titulo = titulo,
            Ordem = 0
        };
        db.TarefasDemanda.Add(tarefa);
        await db.SaveChangesAsync();
        return tarefa;
    }
}
