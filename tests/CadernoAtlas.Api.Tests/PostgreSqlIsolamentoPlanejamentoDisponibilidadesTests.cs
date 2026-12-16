using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.PlanejamentoSemanal;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Tests;

// E3.3 no banco real: replay cruzado da proposta contra a
// transação serializável e confirmação sobrepondo sessão ativa
// de outro proprietário (exclusion constraint é por usuário).
// Banco compartilhado e persistente: títulos únicos, semana
// aleatória distante, asserções por id e limpeza.
[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlIsolamentoPlanejamentoDisponibilidadesTests(
    PostgreSqlSessoesEstudoFixture fixture)
    : IAsyncLifetime
{
    private readonly HashSet<int> _demandasCriadas = [];
    private readonly HashSet<int> _disponibilidadesCriadas = [];
    private readonly HashSet<int> _sessoesCriadas = [];

    private static string TituloUnico(string prefixo) =>
        $"{prefixo} {Guid.NewGuid():N}";

    private static DateOnly SegundaAleatoria()
    {
        var data = new DateOnly(2040, 1, 1)
            .AddDays(Random.Shared.Next(0, 3000));
        while (data.DayOfWeek != DayOfWeek.Monday)
        {
            data = data.AddDays(1);
        }

        return data;
    }

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        await using var db = fixture.CreateDbContext();

        if (_sessoesCriadas.Count > 0)
        {
            var sessoes = await db.SessoesEstudo
                .Where(s => _sessoesCriadas.Contains(s.Id))
                .ToListAsync();
            db.SessoesEstudo.RemoveRange(sessoes);
        }

        if (_demandasCriadas.Count > 0)
        {
            var demandas = await db.DemandasAcademicas
                .Where(d => _demandasCriadas.Contains(d.Id))
                .ToListAsync();
            db.DemandasAcademicas.RemoveRange(demandas);
        }

        if (_disponibilidadesCriadas.Count > 0)
        {
            var disponibilidades = await db.DisponibilidadesEstudo
                .Where(d => _disponibilidadesCriadas.Contains(d.Id))
                .ToListAsync();
            db.DisponibilidadesEstudo.RemoveRange(disponibilidades);
        }

        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Confirmar_PropostaDeOutro_409SemSessoesNoBancoReal()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();
        var inicioSemana = SegundaAleatoria();

        var demandaA = await SemearDemandaEDisponibilidadeAsync(
            factory.UsuarioIdTeste,
            TituloUnico("Demanda A replay E3.3 PG"),
            inicioSemana);

        var previaA = await ObterPreviaAsync(clientA, inicioSemana);
        Assert.Contains(
            previaA.Alocacoes,
            alocacao => alocacao.DemandaAcademicaId == demandaA);

        using var resposta = await ConfirmarAsync(clientB, previaA);
        Assert.Equal(HttpStatusCode.Conflict, resposta.StatusCode);

        await using var db = fixture.CreateDbContext();
        Assert.Equal(
            0,
            await db.SessoesEstudo.CountAsync(
                s => s.DemandaAcademicaId == demandaA));
        var demandaRelida = await db.DemandasAcademicas
            .AsNoTracking()
            .SingleAsync(d => d.Id == demandaA);
        Assert.Equal(
            factory.UsuarioIdTeste, demandaRelida.UsuarioId);
        Assert.Equal(
            SituacaoDemandaAcademica.Pendente, demandaRelida.Situacao);
    }

    [Fact]
    public async Task Confirmar_SobrepondoSessaoAtivaDeOutro_Permitido()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();
        var inicioSemana = SegundaAleatoria();

        // Sessão ativa de A segunda 9h-10h; a única
        // disponibilidade de B é esse mesmo intervalo.
        var sessaoA = await SemearSessaoAtivaAsync(
            factory.UsuarioIdTeste,
            TituloUnico("Sessão A sobreposicao E3.3 PG"),
            inicioSemana,
            new TimeOnly(9, 0),
            60);
        var demandaB = await SemearDemandaEDisponibilidadeAsync(
            factory.UsuarioIdSegundoTeste,
            TituloUnico("Demanda B sobreposicao E3.3 PG"),
            inicioSemana);

        var previaB = await ObterPreviaAsync(clientB, inicioSemana);
        var alocacaoB = Assert.Single(
            previaB.Alocacoes,
            alocacao => alocacao.DemandaAcademicaId == demandaB);
        Assert.Equal(inicioSemana, alocacaoB.DataPlanejada);
        Assert.Equal(new TimeOnly(9, 0), alocacaoB.HoraInicio);

        using var resposta = await ConfirmarAsync(clientB, previaB);
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);

        var confirmacao = await resposta.Content
            .ReadFromJsonAsync<ConfirmarPlanejamentoSemanalResponse>();
        Assert.NotNull(confirmacao);
        foreach (var sessao in confirmacao.SessoesCriadas)
        {
            _sessoesCriadas.Add(sessao.Id);
        }

        var criada = Assert.Single(
            confirmacao.SessoesCriadas,
            sessao => sessao.DemandaAcademicaId == demandaB);
        Assert.Equal(inicioSemana, criada.DataPlanejada);
        Assert.Equal(new TimeOnly(9, 0), criada.HoraInicioPlanejada);

        await using var db = fixture.CreateDbContext();
        var persistida = await db.SessoesEstudo
            .AsNoTracking()
            .SingleAsync(s => s.Id == criada.Id);
        Assert.Equal(factory.UsuarioIdSegundoTeste, persistida.UsuarioId);
        var sessaoARelida = await db.SessoesEstudo
            .AsNoTracking()
            .SingleAsync(s => s.Id == sessaoA);
        Assert.Equal(factory.UsuarioIdTeste, sessaoARelida.UsuarioId);
        Assert.Equal(
            SituacaoSessaoEstudo.Planejada, sessaoARelida.Situacao);
    }

    private async Task<int> SemearDemandaEDisponibilidadeAsync(
        Guid usuarioId,
        string titulo,
        DateOnly inicioSemana)
    {
        await using var db = fixture.CreateDbContext();
        var demanda = new DemandaAcademica
        {
            UsuarioId = usuarioId,
            Titulo = titulo,
            EsforcoEstimadoMinutos = 60,
            Importancia = ImportanciaDemandaAcademica.Alta,
            // Prazo antigo: prioridade máxima na prévia, mesmo
            // com resíduos de outras execuções no banco.
            Prazo = new DateOnly(2000, 1, 1),
            Situacao = SituacaoDemandaAcademica.Pendente
        };
        var disponibilidade = new DisponibilidadeEstudo
        {
            UsuarioId = usuarioId,
            Data = inicioSemana,
            HoraInicio = new TimeOnly(9, 0),
            HoraFim = new TimeOnly(10, 0)
        };
        db.DemandasAcademicas.Add(demanda);
        db.DisponibilidadesEstudo.Add(disponibilidade);
        await db.SaveChangesAsync();
        _demandasCriadas.Add(demanda.Id);
        _disponibilidadesCriadas.Add(disponibilidade.Id);
        return demanda.Id;
    }

    private async Task<int> SemearSessaoAtivaAsync(
        Guid usuarioId,
        string titulo,
        DateOnly data,
        TimeOnly horaInicio,
        int duracaoMinutos)
    {
        await using var db = fixture.CreateDbContext();
        var sessao = new SessaoEstudo
        {
            UsuarioId = usuarioId,
            Titulo = titulo,
            DataPlanejada = data,
            HoraInicioPlanejada = horaInicio,
            DuracaoPlanejadaMinutos = duracaoMinutos,
            Situacao = SituacaoSessaoEstudo.Planejada
        };
        db.SessoesEstudo.Add(sessao);
        await db.SaveChangesAsync();
        _sessoesCriadas.Add(sessao.Id);
        return sessao.Id;
    }

    private static async Task<PlanejamentoSemanalResponse> ObterPreviaAsync(
        HttpClient client,
        DateOnly inicioSemana)
    {
        using var resposta = await client.GetAsync(
            $"/api/planejamento-semanal/previa?inicioSemana={inicioSemana:yyyy-MM-dd}");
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
}
