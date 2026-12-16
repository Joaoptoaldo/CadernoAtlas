using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Contracts.DemandasAcademicas;
using CadernoAtlas.Api.Contracts.SessoesEstudo;
using CadernoAtlas.Api.Contracts.TarefasDemanda;
using CadernoAtlas.Api.Models;

namespace CadernoAtlas.Api.Tests;

// E3.2: isolamento de sessões e vínculos. A é o dono, B é o
// terceiro autenticado; sessão de outro dono responde 404
// indistinguível de inexistente, nunca o 409 de transição, e
// vínculo de outro dono responde o mesmo 400 de inexistente.
public sealed class IsolamentoSessoesEstudoTests
{
    private const int IdInexistente = 999999;

    [Fact]
    public async Task Listar_SoProprias_ComESemFiltros()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var sessaoA = await CriarSessaoAsync(clientA, "Sessão de A listagem");
        var sessaoB = await CriarSessaoAsync(clientB, "Sessão de B listagem");

        var listaB = await clientB.GetFromJsonAsync<
            List<SessaoEstudoResponse>>("/api/sessoes-estudo");
        Assert.Contains(listaB!, s => s.Id == sessaoB.Id);
        Assert.DoesNotContain(listaB!, s => s.Id == sessaoA.Id);

        var filtradaB = await clientB.GetFromJsonAsync<
            List<SessaoEstudoResponse>>(
            "/api/sessoes-estudo?dataDe=2026-11-01&dataAte=2026-11-30" +
            "&situacao=0");
        Assert.Contains(filtradaB!, s => s.Id == sessaoB.Id);
        Assert.DoesNotContain(filtradaB!, s => s.Id == sessaoA.Id);

        var listaA = await clientA.GetFromJsonAsync<
            List<SessaoEstudoResponse>>("/api/sessoes-estudo");
        Assert.Contains(listaA!, s => s.Id == sessaoA.Id);
        Assert.DoesNotContain(listaA!, s => s.Id == sessaoB.Id);
    }

    [Fact]
    public async Task ObterPorId_OutroDono_404IgualInexistente()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var sessaoA = await CriarSessaoAsync(clientA, "Sessão de A obter");

        using var deOutro = await clientB.GetAsync(
            $"/api/sessoes-estudo/{sessaoA.Id}");
        using var inexistente = await clientB.GetAsync(
            $"/api/sessoes-estudo/{IdInexistente}");
        Assert.Equal(HttpStatusCode.NotFound, deOutro.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, inexistente.StatusCode);
        Assert.Equal(
            NormalizarTraceId(
                await inexistente.Content.ReadAsStringAsync()),
            NormalizarTraceId(
                await deOutro.Content.ReadAsStringAsync()));

        var propria = await clientA.GetFromJsonAsync<SessaoEstudoResponse>(
            $"/api/sessoes-estudo/{sessaoA.Id}");
        Assert.Equal(sessaoA.Id, propria!.Id);
    }

    [Fact]
    public async Task Atualizar_OutroDono_404_Nunca409()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var planejada = await CriarSessaoAsync(clientA, "Sessão A planejada");
        var emAndamento = await CriarSessaoAsync(
            clientA, "Sessão A andamento", hora: "16:00:00");
        await TransicaoAsync(clientA, emAndamento.Id, "iniciar");

        foreach (var alvo in new[] { planejada, emAndamento })
        {
            using var resposta = await clientB.PutAsJsonAsync(
                $"/api/sessoes-estudo/{alvo.Id}",
                Request("Titulo invadido", hora: "18:00:00"));
            Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
        }

        var relida = await clientA.GetFromJsonAsync<SessaoEstudoResponse>(
            $"/api/sessoes-estudo/{planejada.Id}");
        Assert.Equal("Sessão A planejada", relida!.Titulo);
        Assert.Equal(new TimeOnly(14, 0), relida.HoraInicioPlanejada);
    }

    [Fact]
    public async Task Iniciar_OutroDono_404_Nunca409()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var planejada = await CriarSessaoAsync(clientA, "Sessão A iniciar");
        var emAndamento = await CriarSessaoAsync(
            clientA, "Sessão A ja iniciada", hora: "16:00:00");
        await TransicaoAsync(clientA, emAndamento.Id, "iniciar");

        foreach (var alvo in new[] { planejada, emAndamento })
        {
            using var resposta = await clientB.PostAsync(
                $"/api/sessoes-estudo/{alvo.Id}/iniciar", null);
            Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
        }

        var relida = await clientA.GetFromJsonAsync<SessaoEstudoResponse>(
            $"/api/sessoes-estudo/{planejada.Id}");
        Assert.Equal(SituacaoSessaoEstudo.Planejada, relida!.Situacao);
    }

    [Fact]
    public async Task Concluir_OutroDono_404_Nunca409()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var planejada = await CriarSessaoAsync(clientA, "Sessão A concluir");
        var emAndamento = await CriarSessaoAsync(
            clientA, "Sessão A concluindo", hora: "16:00:00");
        await TransicaoAsync(clientA, emAndamento.Id, "iniciar");

        foreach (var alvo in new[] { planejada, emAndamento })
        {
            using var resposta = await clientB.PostAsync(
                $"/api/sessoes-estudo/{alvo.Id}/concluir", null);
            Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
        }

        var relida = await clientA.GetFromJsonAsync<SessaoEstudoResponse>(
            $"/api/sessoes-estudo/{emAndamento.Id}");
        Assert.Equal(SituacaoSessaoEstudo.EmAndamento, relida!.Situacao);
    }

    [Fact]
    public async Task Cancelar_OutroDono_404_Nunca409()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var planejada = await CriarSessaoAsync(clientA, "Sessão A cancelar");
        var concluida = await CriarSessaoAsync(
            clientA, "Sessão A concluida", hora: "16:00:00");
        await TransicaoAsync(clientA, concluida.Id, "iniciar");
        await TransicaoAsync(clientA, concluida.Id, "concluir");

        foreach (var alvo in new[] { planejada, concluida })
        {
            using var resposta = await clientB.PostAsync(
                $"/api/sessoes-estudo/{alvo.Id}/cancelar", null);
            Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
        }

        var relida = await clientA.GetFromJsonAsync<SessaoEstudoResponse>(
            $"/api/sessoes-estudo/{planejada.Id}");
        Assert.Equal(SituacaoSessaoEstudo.Planejada, relida!.Situacao);
    }

    [Fact]
    public async Task Excluir_OutroDono_404_SessaoIntacta()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var planejada = await CriarSessaoAsync(clientA, "Sessão A excluir");
        var emAndamento = await CriarSessaoAsync(
            clientA, "Sessão A excluindo", hora: "16:00:00");
        await TransicaoAsync(clientA, emAndamento.Id, "iniciar");

        foreach (var alvo in new[] { planejada, emAndamento })
        {
            using var resposta = await clientB.DeleteAsync(
                $"/api/sessoes-estudo/{alvo.Id}");
            Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
        }

        var relida = await clientA.GetFromJsonAsync<SessaoEstudoResponse>(
            $"/api/sessoes-estudo/{planejada.Id}");
        Assert.Equal(planejada.Id, relida!.Id);
    }

    [Fact]
    public async Task Criar_ComVinculoDeOutroDono_400IgualInexistente()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var (demandaA, tarefaA) = await CriarDemandaETarefaAsync(clientA);

        var erroDemandaAlheia = await CriarEsperando400Async(
            clientB, demandaId: demandaA.Id);
        var erroDemandaInexistente = await CriarEsperando400Async(
            clientB, demandaId: IdInexistente);
        Assert.Equal(erroDemandaInexistente, erroDemandaAlheia);

        var erroTarefaAlheia = await CriarEsperando400Async(
            clientB, tarefaId: tarefaA.Id);
        var erroTarefaInexistente = await CriarEsperando400Async(
            clientB, tarefaId: IdInexistente);
        Assert.Equal(erroTarefaInexistente, erroTarefaAlheia);
    }

    [Fact]
    public async Task Atualizar_ComVinculoDeOutroDono_400IgualInexistente()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var (demandaA, tarefaA) = await CriarDemandaETarefaAsync(clientA);
        var (demandaB, _) = await CriarDemandaETarefaAsync(clientB);
        var sessaoB = await CriarSessaoAsync(
            clientB, "Sessão de B vinculo", demandaId: demandaB.Id);

        foreach (var (demandaId, tarefaId) in new (int?, int?)[]
        {
            (demandaA.Id, null),
            (null, tarefaA.Id),
            (IdInexistente, null),
            (null, IdInexistente)
        })
        {
            using var resposta = await clientB.PutAsJsonAsync(
                $"/api/sessoes-estudo/{sessaoB.Id}",
                Request(
                    "Sessão de B vinculo",
                    demandaId: demandaId,
                    tarefaId: tarefaId));
            Assert.Equal(HttpStatusCode.BadRequest, resposta.StatusCode);
        }

        var relida = await clientB.GetFromJsonAsync<SessaoEstudoResponse>(
            $"/api/sessoes-estudo/{sessaoB.Id}");
        Assert.Equal(demandaB.Id, relida!.DemandaAcademicaId);
        Assert.Null(relida.TarefaDemandaId);
    }

    [Fact]
    public async Task Criar_ComDemandaETarefaDeOutroDono_400Generico()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var (demandaA, tarefaA) = await CriarDemandaETarefaAsync(clientA);

        // Ambos os campos com ids de A: mesmo 400 de
        // exclusividade, sem oráculo de existência.
        var erro = await CriarEsperando400Async(
            clientB, demandaId: demandaA.Id, tarefaId: tarefaA.Id);
        var erroInexistentes = await CriarEsperando400Async(
            clientB, demandaId: IdInexistente, tarefaId: IdInexistente);
        Assert.Equal(erroInexistentes, erro);

        // Controle positivo: B cria com vínculo próprio.
        var (demandaB, _) = await CriarDemandaETarefaAsync(clientB);
        var sessaoB = await CriarSessaoAsync(
            clientB, "Sessão de B controle", demandaId: demandaB.Id);
        Assert.Equal(demandaB.Id, sessaoB.DemandaAcademicaId);
    }

    private static async Task<(
        CustomWebApplicationFactory Factory,
        HttpClient ClientA,
        HttpClient ClientB)> PrepararAsync()
    {
        var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        var clientA = factory.CreateClient();
        var clientB = await factory.CriarClienteSegundoUsuarioAsync();
        return (factory, clientA, clientB);
    }

    private static CriarSessaoEstudoRequest Request(
        string titulo,
        string hora = "14:00:00",
        int? demandaId = null,
        int? tarefaId = null) => new()
    {
        Titulo = titulo,
        DataPlanejada = new DateOnly(2026, 11, 10),
        HoraInicioPlanejada = TimeOnly.Parse(hora),
        DuracaoPlanejadaMinutos = 60,
        DemandaAcademicaId = demandaId,
        TarefaDemandaId = tarefaId
    };

    private static async Task<SessaoEstudoResponse> CriarSessaoAsync(
        HttpClient client,
        string titulo,
        string hora = "14:00:00",
        int? demandaId = null)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/sessoes-estudo",
            Request(titulo, hora, demandaId));
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        return (await resposta.Content
            .ReadFromJsonAsync<SessaoEstudoResponse>())!;
    }

    private static async Task<string> CriarEsperando400Async(
        HttpClient client,
        int? demandaId = null,
        int? tarefaId = null)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/sessoes-estudo",
            Request("Sessão vinculo invalido", demandaId: demandaId, tarefaId: tarefaId));
        Assert.Equal(HttpStatusCode.BadRequest, resposta.StatusCode);
        return NormalizarTraceId(
            await resposta.Content.ReadAsStringAsync());
    }

    private static string NormalizarTraceId(string corpo)
    {
        using var documento = JsonDocument.Parse(corpo);
        var campos = documento.RootElement.EnumerateObject()
            .Where(p => p.Name != "traceId")
            .Select(p => $"{p.Name}={p.Value}");
        return string.Join(";", campos);
    }

    private static async Task TransicaoAsync(
        HttpClient client, int id, string acao)
    {
        using var resposta = await client.PostAsync(
            $"/api/sessoes-estudo/{id}/{acao}", null);
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
    }

    private static async Task<(
        DemandaAcademicaResponse Demanda,
        TarefaDemandaResponse Tarefa)> CriarDemandaETarefaAsync(
        HttpClient client)
    {
        using var respostaDemanda = await client.PostAsJsonAsync(
            "/api/demandas-academicas",
            new
            {
                titulo = $"Demanda vinculo {Guid.NewGuid():N}",
                tipo = 0,
                importancia = 2
            });
        Assert.Equal(HttpStatusCode.Created, respostaDemanda.StatusCode);
        var demanda = (await respostaDemanda.Content
            .ReadFromJsonAsync<DemandaAcademicaResponse>())!;

        using var respostaTarefa = await client.PostAsJsonAsync(
            $"/api/demandas-academicas/{demanda.Id}/tarefas",
            new { titulo = "Tarefa vinculo" });
        Assert.Equal(HttpStatusCode.Created, respostaTarefa.StatusCode);
        var tarefa = (await respostaTarefa.Content
            .ReadFromJsonAsync<TarefaDemandaResponse>())!;

        return (demanda, tarefa);
    }
}
