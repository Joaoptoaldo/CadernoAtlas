using CadernoAtlas.Api.Contracts.PlanejamentoSemanal;
using CadernoAtlas.Api.Contracts.SessoesEstudo;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Interfaces;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using System.Data;

namespace CadernoAtlas.Api.Services;

public sealed class PlanejamentoSemanalService
    : IPlanejamentoSemanalService
{
    private readonly AppDbContext _dbContext;
    private readonly PlanejadorSemanal _planejador;
    private readonly PlanejamentoSemanalPropostaIdService _propostaIdService;
    private readonly TimeProvider _timeProvider;
    private readonly TimeZoneInfo _fusoHorario;

    public PlanejamentoSemanalService(
        AppDbContext dbContext,
        PlanejadorSemanal planejador,
        PlanejamentoSemanalPropostaIdService propostaIdService,
        TimeProvider timeProvider,
        TimeZoneInfo fusoHorario)
    {
        _dbContext = dbContext;
        _planejador = planejador;
        _propostaIdService = propostaIdService;
        _timeProvider = timeProvider;
        _fusoHorario = fusoHorario;
    }

    public async Task<PlanejamentoSemanalResponse> ObterPreviaAsync(
        DateOnly inicioSemana,
        CancellationToken cancellationToken)
    {
        var agora = _timeProvider.GetUtcNow();

        var dados = await CarregarDadosAsync(
            inicioSemana,
            cancellationToken);

        var planejamento = _planejador.Planejar(
            new PlanejarSemanaRequest(inicioSemana, agora),
            dados.Demandas,
            dados.Disponibilidades,
            dados.SessoesAtivas);

        var fingerprintDados =
            PlanejamentoSemanalDadosFingerprintService.Calcular(
                dados.Demandas,
                dados.Disponibilidades,
                dados.SessoesAtivas);

        var propostaId = _propostaIdService.GerarPropostaId(
            planejamento.InicioSemana,
            planejamento.Agora,
            fingerprintDados,
            planejamento.Alocacoes);

        return planejamento with
        {
            PropostaId = propostaId
        };
    }

    public async Task<ConfirmarPlanejamentoSemanalResultado> ConfirmarAsync(
        DateOnly inicioSemana,
        DateTimeOffset agoraOriginal,
        string? propostaId,
        IReadOnlyList<AlocacaoPlanejamentoResponse> alocacoes,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(alocacoes);

        var agoraOriginalUtc = agoraOriginal.ToUniversalTime();
        var agoraAtual = _timeProvider.GetUtcNow();

        await using var transacao =
            await _dbContext.Database.BeginTransactionAsync(
                IsolationLevel.Serializable,
                cancellationToken);

        try
        {
            var dados = await CarregarDadosAsync(
                inicioSemana,
                cancellationToken);

            var fingerprintDados =
                PlanejamentoSemanalDadosFingerprintService.Calcular(
                    dados.Demandas,
                    dados.Disponibilidades,
                    dados.SessoesAtivas);

            var planejamento = _planejador.Planejar(
                new PlanejarSemanaRequest(inicioSemana, agoraOriginalUtc),
                dados.Demandas,
                dados.Disponibilidades,
                dados.SessoesAtivas);

            if (!_propostaIdService.ValidarPropostaId(
                    propostaId,
                    inicioSemana,
                    agoraOriginalUtc,
                    fingerprintDados,
                    alocacoes) ||
                !planejamento.Alocacoes.SequenceEqual(alocacoes) ||
                !AlocacoesContinuamNoFuturo(
                    planejamento.Alocacoes,
                    agoraAtual))
            {
                await transacao.RollbackAsync(CancellationToken.None);
                return ConfirmarPlanejamentoSemanalResultado.Conflito(
                    ConfirmarPlanejamentoSemanalStatus.PropostaDesatualizada);
            }

            var sessoes = planejamento.Alocacoes
                .Select(alocacao => new SessaoEstudo
                {
                    Titulo = alocacao.Titulo,
                    DataPlanejada = alocacao.DataPlanejada,
                    HoraInicioPlanejada = alocacao.HoraInicio,
                    DuracaoPlanejadaMinutos =
                        alocacao.DuracaoPlanejadaMinutos,
                    Situacao = SituacaoSessaoEstudo.Planejada,
                    DemandaAcademicaId = alocacao.DemandaAcademicaId,
                    TarefaDemandaId = alocacao.TarefaDemandaId,
                    CriadoEm = agoraAtual.UtcDateTime
                })
                .ToList();

            _dbContext.SessoesEstudo.AddRange(sessoes);
            await _dbContext.SaveChangesAsync(cancellationToken);
            await transacao.CommitAsync(cancellationToken);

            return ConfirmarPlanejamentoSemanalResultado.Confirmado(
                new ConfirmarPlanejamentoSemanalResponse(
                    inicioSemana,
                    agoraOriginalUtc,
                    sessoes.Select(ParaResposta).ToList()));
        }
        catch (DbUpdateException excecao)
            when (EhViolacaoDeSobreposicao(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.SessaoSobreposta);
        }
        catch (DbUpdateException excecao)
            when (EhDeadlock(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.Deadlock);
        }
        catch (InvalidOperationException excecao)
            when (EhDeadlock(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.Deadlock);
        }
        catch (Exception excecao)
            when (EhFalhaDeSerializacao(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.FalhaDeSerializacao);
        }
    }

    private async Task<DadosPlanejamento> CarregarDadosAsync(
        DateOnly inicioSemana,
        CancellationToken cancellationToken)
    {
        var fimSemana = inicioSemana.AddDays(6);

        var demandas = await _dbContext.DemandasAcademicas
            .AsNoTracking()
            .Where(demanda =>
                demanda.Situacao == SituacaoDemandaAcademica.Pendente ||
                demanda.Situacao == SituacaoDemandaAcademica.EmAndamento)
            .Include(demanda => demanda.Tarefas)
            .ToListAsync(cancellationToken);

        var disponibilidades = await _dbContext.DisponibilidadesEstudo
            .AsNoTracking()
            .Where(disponibilidade =>
                disponibilidade.Data >= inicioSemana &&
                disponibilidade.Data <= fimSemana)
            .ToListAsync(cancellationToken);

        // Sessões ativas também suprimem a atividade vinculada quando sua data
        // está fora da semana; sessões antigas podem ainda cruzar a fronteira.
        var sessoesAtivas = await _dbContext.SessoesEstudo
            .AsNoTracking()
            .Where(sessao =>
                sessao.Situacao == SituacaoSessaoEstudo.Planejada ||
                sessao.Situacao == SituacaoSessaoEstudo.EmAndamento)
            .ToListAsync(cancellationToken);

        return new DadosPlanejamento(
            demandas,
            disponibilidades,
            sessoesAtivas);
    }

    private bool AlocacoesContinuamNoFuturo(
        IReadOnlyCollection<AlocacaoPlanejamentoResponse> alocacoes,
        DateTimeOffset agora)
    {
        var agoraLocal = TimeZoneInfo.ConvertTime(
            agora,
            _fusoHorario);

        var instanteAtualLocal = agoraLocal.DateTime;

        return alocacoes.All(alocacao =>
        {
            var inicioPlanejadoLocal = alocacao.DataPlanejada.ToDateTime(
                alocacao.HoraInicio,
                DateTimeKind.Unspecified);

            return inicioPlanejadoLocal > instanteAtualLocal;
        });
    }

    private static bool EhFalhaDeSerializacao(Exception excecao)
    {
        for (Exception? atual = excecao;
            atual is not null;
            atual = atual.InnerException)
        {
            if (atual is PostgresException postgresException
                && postgresException.SqlState == "40001")
            {
                return true;
            }
        }

        return false;
    }

    private static bool EhDeadlock(Exception excecao)
    {
        for (Exception? atual = excecao;
            atual is not null;
            atual = atual.InnerException)
        {
            if (atual is PostgresException postgresException
                && postgresException.SqlState == "40P01")
            {
                return true;
            }
        }

        return false;
    }

    private static bool EhViolacaoDeSobreposicao(Exception excecao)
    {
        for (Exception? atual = excecao;
            atual is not null;
            atual = atual.InnerException)
        {
            if (atual is PostgresException postgresException
                && postgresException.SqlState == "23P01"
                && postgresException.ConstraintName
                    == "EX_SessoesEstudo_SemSobreposicaoAtiva")
            {
                return true;
            }
        }

        return false;
    }

    private static SessaoEstudoResponse ParaResposta(SessaoEstudo sessao)
    {
        return new SessaoEstudoResponse(
            sessao.Id,
            sessao.Titulo,
            sessao.DataPlanejada,
            sessao.HoraInicioPlanejada,
            sessao.DuracaoPlanejadaMinutos,
            sessao.DuracaoRealMinutos,
            sessao.Situacao,
            sessao.DemandaAcademicaId,
            sessao.TarefaDemandaId,
            sessao.Observacoes,
            sessao.CriadoEm,
            sessao.InicioRealEm,
            sessao.ConcluidaEm,
            sessao.CanceladaEm);
    }

    private sealed record DadosPlanejamento(
        IReadOnlyList<DemandaAcademica> Demandas,
        IReadOnlyList<DisponibilidadeEstudo> Disponibilidades,
        IReadOnlyList<SessaoEstudo> SessoesAtivas);
}
