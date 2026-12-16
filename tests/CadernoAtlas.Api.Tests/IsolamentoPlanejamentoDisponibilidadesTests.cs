using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.DisponibilidadesEstudo;
using CadernoAtlas.Api.Contracts.PlanejamentoSemanal;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// E3.3: isolamento de planejamento semanal e disponibilidades.
// A é o dono, B é o terceiro autenticado; a prévia de B não pode
// revelar a agenda de A por alocações, horários, motivos,
// contadores ou invalidação, e a proposta é vinculada ao usuário
// pelo HMAC (replay cruzado, inclusive vazio, é o mesmo 409).
public sealed class IsolamentoPlanejamentoDisponibilidadesTests
{
    private static readonly DateOnly InicioSemana = new(2026, 10, 19);
    private static readonly DateTimeOffset Agora = new(
        2026, 10, 19, 8, 0, 0, TimeSpan.FromHours(-3));

    [Fact]
    public async Task Previa_SoDadosProprios_SemTitulosNemIdsDeOutro()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var demandaB = await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdSegundoTeste, "Demanda de B previa");

        // Prévia de B antes de existirem dados de A.
        var antes = await ObterPreviaAsync(clientB);

        var demandaA = await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdTeste, "Demanda de A previa");

        var depois = await ObterPreviaAsync(clientB);
        var previaA = await ObterPreviaAsync(clientA);

        // Comparação semântica: alocações, não alocadas, motivos
        // e contadores idênticos com ou sem dados de A (HMAC e
        // instante de emissão fora da comparação).
        Assert.Equal(antes.InicioSemana, depois.InicioSemana);
        Assert.Equal(antes.Alocacoes, depois.Alocacoes);
        Assert.Equal(antes.NaoAlocadas, depois.NaoAlocadas);
        Assert.Equal(antes.Alocacoes.Count, depois.Alocacoes.Count);
        Assert.Equal(antes.NaoAlocadas.Count, depois.NaoAlocadas.Count);

        var alocacaoB = Assert.Single(depois.Alocacoes);
        Assert.Equal(demandaB, alocacaoB.DemandaAcademicaId);
        Assert.Equal("Demanda de B previa", alocacaoB.Titulo);
        Assert.DoesNotContain(
            depois.NaoAlocadas,
            atividade => atividade.DemandaAcademicaId == demandaA);

        var alocacaoA = Assert.Single(previaA.Alocacoes);
        Assert.Equal(demandaA, alocacaoA.DemandaAcademicaId);
        Assert.Equal("Demanda de A previa", alocacaoA.Titulo);
    }

    [Fact]
    public async Task Previa_SessaoAtivaDeOutro_NaoBloqueiaNemSuprime()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var demandaB = await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdSegundoTeste, "Demanda de B sessao");

        // Sessão ativa de A no único horário de B, vinculada a
        // demanda de A: não bloqueia nem suprime a atividade de B.
        var demandaA = await SemearDemandaAsync(
            factory, factory.UsuarioIdTeste, "Demanda de A sessao");
        await SemearSessaoAtivaAsync(
            factory,
            factory.UsuarioIdTeste,
            "Sessão ativa de A",
            demandaA,
            InicioSemana,
            new TimeOnly(9, 0),
            60);

        var previaB = await ObterPreviaAsync(clientB);

        var alocacao = Assert.Single(previaB.Alocacoes);
        Assert.Equal(demandaB, alocacao.DemandaAcademicaId);
        Assert.Equal(new TimeOnly(9, 0), alocacao.HoraInicio);
        Assert.DoesNotContain(
            previaB.NaoAlocadas,
            atividade =>
                atividade.Motivo ==
                    MotivoNaoAlocacao.HorarioOcupadoPorSessaoExistente);
        Assert.DoesNotContain(
            previaB.NaoAlocadas,
            atividade => atividade.DemandaAcademicaId == demandaA);
    }

    [Fact]
    public async Task Previa_DisponibilidadeDeOutro_NaoAbreHorario()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var demandaB = await SemearDemandaAsync(
            factory, factory.UsuarioIdSegundoTeste, "Demanda de B sem horario");
        await SemearDisponibilidadeAsync(
            factory,
            factory.UsuarioIdTeste,
            InicioSemana,
            new TimeOnly(9, 0),
            new TimeOnly(12, 0));

        var previaB = await ObterPreviaAsync(clientB);

        Assert.Empty(previaB.Alocacoes);
        var naoAlocada = Assert.Single(previaB.NaoAlocadas);
        Assert.Equal(demandaB, naoAlocada.DemandaAcademicaId);
        Assert.Equal(
            MotivoNaoAlocacao.SemDisponibilidadeNaSemana,
            naoAlocada.Motivo);
    }

    [Fact]
    public async Task Confirmar_PropostaComAlocacoesDeOutro_409SemSessoes()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var demandaA = await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdTeste, "Demanda de A replay");
        var previaA = await ObterPreviaAsync(clientA);
        Assert.NotEmpty(previaA.Alocacoes);

        using var resposta = await ConfirmarAsync(clientB, previaA);
        Assert.Equal(HttpStatusCode.Conflict, resposta.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(
            0,
            await db.SessoesEstudo.CountAsync(
                s => s.UsuarioId == factory.UsuarioIdSegundoTeste));
        Assert.Equal(
            0,
            await db.SessoesEstudo.CountAsync(
                s => s.DemandaAcademicaId == demandaA));
        var demandaRelida = await db.DemandasAcademicas
            .AsNoTracking()
            .SingleAsync(d => d.Id == demandaA);
        Assert.Equal(SituacaoDemandaAcademica.Pendente, demandaRelida.Situacao);
    }

    [Fact]
    public async Task Confirmar_PropostaVaziaDeOutro_409()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        // Nem A nem B têm dados elegíveis: fingerprint igual, e
        // mesmo assim o replay cruzado da proposta vazia é 409,
        // porque o vínculo é o usuário no HMAC.
        var previaA = await ObterPreviaAsync(clientA);
        Assert.Empty(previaA.Alocacoes);

        using var resposta = await ConfirmarAsync(clientB, previaA);
        Assert.Equal(HttpStatusCode.Conflict, resposta.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(0, await db.SessoesEstudo.CountAsync());
    }

    [Fact]
    public async Task Confirmar_PropriaProposta_CriaSessoesDoDono()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var demandaB = await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdSegundoTeste, "Demanda de B controle");
        await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdTeste, "Demanda de A controle");

        var previaB = await ObterPreviaAsync(clientB);
        using var resposta = await ConfirmarAsync(clientB, previaB);
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);

        var confirmacao = await resposta.Content
            .ReadFromJsonAsync<ConfirmarPlanejamentoSemanalResponse>();
        var sessao = Assert.Single(confirmacao!.SessoesCriadas);
        Assert.Equal(demandaB, sessao.DemandaAcademicaId);
        Assert.Null(sessao.TarefaDemandaId);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var persistida = await db.SessoesEstudo
            .AsNoTracking()
            .SingleAsync(s => s.Id == sessao.Id);
        Assert.Equal(factory.UsuarioIdSegundoTeste, persistida.UsuarioId);
        Assert.Equal(demandaB, persistida.DemandaAcademicaId);
    }

    [Fact]
    public async Task Confirmar_DadosDeOutroAlterados_NaoInvalidaProposta()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var demandaB = await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdSegundoTeste, "Demanda de B estavel");
        var demandaA = await SemearDemandaEDisponibilidadeAsync(
            factory, factory.UsuarioIdTeste, "Demanda de A mutavel");

        var previaB = await ObterPreviaAsync(clientB);

        // A altera os próprios dados entre a prévia e a
        // confirmação de B: não invalida a proposta de B.
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var demanda = await db.DemandasAcademicas
                .SingleAsync(d => d.Id == demandaA);
            demanda.Importancia = ImportanciaDemandaAcademica.Alta;
            demanda.EsforcoEstimadoMinutos = 30;
            db.DisponibilidadesEstudo.Add(new DisponibilidadeEstudo
            {
                UsuarioId = factory.UsuarioIdTeste,
                Data = InicioSemana.AddDays(1),
                HoraInicio = new TimeOnly(9, 0),
                HoraFim = new TimeOnly(12, 0)
            });
            await db.SaveChangesAsync();
        }

        using var resposta = await ConfirmarAsync(clientB, previaB);
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);

        var confirmacao = await resposta.Content
            .ReadFromJsonAsync<ConfirmarPlanejamentoSemanalResponse>();
        Assert.NotEmpty(confirmacao!.SessoesCriadas);
        Assert.All(
            confirmacao.SessoesCriadas,
            sessao =>
            {
                Assert.Equal(demandaB, sessao.DemandaAcademicaId);
                Assert.Null(sessao.TarefaDemandaId);
            });

        using var verificacaoScope = factory.Services.CreateScope();
        var verificacaoDb = verificacaoScope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        var criadas = await verificacaoDb.SessoesEstudo
            .AsNoTracking()
            .Where(s => confirmacao.SessoesCriadas
                .Select(c => c.Id)
                .Contains(s.Id))
            .ToListAsync();
        Assert.Equal(confirmacao.SessoesCriadas.Count, criadas.Count);
        Assert.All(
            criadas,
            sessao => Assert.Equal(
                factory.UsuarioIdSegundoTeste, sessao.UsuarioId));
        Assert.Equal(
            0,
            await verificacaoDb.SessoesEstudo.CountAsync(
                s => s.DemandaAcademicaId == demandaA));
        var demandaARelida = await verificacaoDb.DemandasAcademicas
            .AsNoTracking()
            .SingleAsync(d => d.Id == demandaA);
        Assert.Equal(ImportanciaDemandaAcademica.Alta, demandaARelida.Importancia);
        Assert.Equal(30, demandaARelida.EsforcoEstimadoMinutos);
    }

    [Fact]
    public async Task ListarDisponibilidades_SoProprias_ComESemPeriodo()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        var deA = await CriarDisponibilidadeAsync(
            clientA, InicioSemana, new TimeOnly(9, 0), new TimeOnly(10, 0));
        var deB = await CriarDisponibilidadeAsync(
            clientB, InicioSemana, new TimeOnly(9, 0), new TimeOnly(10, 0));
        var deBFora = await CriarDisponibilidadeAsync(
            clientB,
            InicioSemana.AddDays(10),
            new TimeOnly(9, 0),
            new TimeOnly(10, 0));

        var listaB = await clientB.GetFromJsonAsync<
            List<DisponibilidadeEstudoResponse>>(
            "/api/disponibilidades-estudo");
        Assert.Contains(listaB!, d => d.Id == deB.Id);
        Assert.Contains(listaB!, d => d.Id == deBFora.Id);
        Assert.DoesNotContain(listaB!, d => d.Id == deA.Id);

        var periodoB = await clientB.GetFromJsonAsync<
            List<DisponibilidadeEstudoResponse>>(
            $"/api/disponibilidades-estudo?dataDe={InicioSemana:yyyy-MM-dd}" +
            $"&dataAte={InicioSemana.AddDays(6):yyyy-MM-dd}");
        var unica = Assert.Single(periodoB!);
        Assert.Equal(deB.Id, unica.Id);

        var listaA = await clientA.GetFromJsonAsync<
            List<DisponibilidadeEstudoResponse>>(
            "/api/disponibilidades-estudo");
        Assert.Contains(listaA!, d => d.Id == deA.Id);
        Assert.DoesNotContain(listaA!, d => d.Id == deB.Id);
    }

    [Fact]
    public async Task CriarDisponibilidade_SobrepostaADeOutro_201()
    {
        var (factory, clientA, clientB) = await PrepararAsync();
        using var _f = factory;
        using var _a = clientA;
        using var _b = clientB;

        await CriarDisponibilidadeAsync(
            clientA, InicioSemana, new TimeOnly(9, 0), new TimeOnly(10, 0));

        // Mesmo intervalo de A não bloqueia B (regressão); sobrepor
        // a própria segue 409.
        var deB = await CriarDisponibilidadeAsync(
            clientB, InicioSemana, new TimeOnly(9, 0), new TimeOnly(10, 0));
        Assert.True(deB.Id > 0);

        using var sobreposta = await clientB.PostAsJsonAsync(
            "/api/disponibilidades-estudo",
            new CriarDisponibilidadeEstudoRequest
            {
                Data = InicioSemana,
                HoraInicio = new TimeOnly(9, 30),
                HoraFim = new TimeOnly(10, 30)
            });
        Assert.Equal(HttpStatusCode.Conflict, sobreposta.StatusCode);
    }

    private static async Task<(
        CustomWebApplicationFactory Factory,
        HttpClient ClientA,
        HttpClient ClientB)> PrepararAsync()
    {
        var factory = new CustomWebApplicationFactory(
            new FixedTimeProvider(Agora));
        await factory.InicializarBancoAsync();
        var clientA = factory.CreateClient();
        var clientB = await factory.CriarClienteSegundoUsuarioAsync();
        return (factory, clientA, clientB);
    }

    private static async Task<PlanejamentoSemanalResponse> ObterPreviaAsync(
        HttpClient client)
    {
        using var resposta = await client.GetAsync(
            $"/api/planejamento-semanal/previa?inicioSemana={InicioSemana:yyyy-MM-dd}");
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        var previa = await resposta.Content
            .ReadFromJsonAsync<PlanejamentoSemanalResponse>();
        Assert.NotNull(previa);
        return previa;
    }

    private static Task<HttpResponseMessage> ConfirmarAsync(
        HttpClient client,
        PlanejamentoSemanalResponse previa) =>
        client.PostAsJsonAsync(
            "/api/planejamento-semanal/confirmar",
            new ConfirmarPlanejamentoSemanalRequest(
                previa.InicioSemana,
                previa.Agora,
                previa.PropostaId,
                previa.Alocacoes));

    private static async Task<int> SemearDemandaAsync(
        CustomWebApplicationFactory factory,
        Guid usuarioId,
        string titulo)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var demanda = new DemandaAcademica
        {
            UsuarioId = usuarioId,
            Titulo = titulo,
            EsforcoEstimadoMinutos = 60,
            Importancia = ImportanciaDemandaAcademica.Media,
            Situacao = SituacaoDemandaAcademica.Pendente
        };
        db.DemandasAcademicas.Add(demanda);
        await db.SaveChangesAsync();
        return demanda.Id;
    }

    private static async Task SemearDisponibilidadeAsync(
        CustomWebApplicationFactory factory,
        Guid usuarioId,
        DateOnly data,
        TimeOnly horaInicio,
        TimeOnly horaFim)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.DisponibilidadesEstudo.Add(new DisponibilidadeEstudo
        {
            UsuarioId = usuarioId,
            Data = data,
            HoraInicio = horaInicio,
            HoraFim = horaFim
        });
        await db.SaveChangesAsync();
    }

    private static async Task<int> SemearDemandaEDisponibilidadeAsync(
        CustomWebApplicationFactory factory,
        Guid usuarioId,
        string titulo)
    {
        var demandaId = await SemearDemandaAsync(factory, usuarioId, titulo);
        await SemearDisponibilidadeAsync(
            factory,
            usuarioId,
            InicioSemana,
            new TimeOnly(9, 0),
            new TimeOnly(10, 0));
        return demandaId;
    }

    private static async Task SemearSessaoAtivaAsync(
        CustomWebApplicationFactory factory,
        Guid usuarioId,
        string titulo,
        int demandaId,
        DateOnly data,
        TimeOnly horaInicio,
        int duracaoMinutos)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.SessoesEstudo.Add(new SessaoEstudo
        {
            UsuarioId = usuarioId,
            Titulo = titulo,
            DemandaAcademicaId = demandaId,
            DataPlanejada = data,
            HoraInicioPlanejada = horaInicio,
            DuracaoPlanejadaMinutos = duracaoMinutos,
            Situacao = SituacaoSessaoEstudo.Planejada
        });
        await db.SaveChangesAsync();
    }

    private static async Task<DisponibilidadeEstudoResponse>
        CriarDisponibilidadeAsync(
            HttpClient client,
            DateOnly data,
            TimeOnly horaInicio,
            TimeOnly horaFim)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/disponibilidades-estudo",
            new CriarDisponibilidadeEstudoRequest
            {
                Data = data,
                HoraInicio = horaInicio,
                HoraFim = horaFim
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        return (await resposta.Content
            .ReadFromJsonAsync<DisponibilidadeEstudoResponse>())!;
    }

    private sealed class FixedTimeProvider(DateTimeOffset instant)
        : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() =>
            instant.ToUniversalTime();
    }
}
