using CadernoAtlas.Api.Contracts.PlanejamentoSemanal;
using CadernoAtlas.Api.Contracts.SessoesEstudo;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Interfaces;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;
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
        Guid usuarioId,
        DateOnly inicioSemana,
        CancellationToken cancellationToken)
    {
        var agora = _timeProvider.GetUtcNow();

        var dados = await CarregarDadosAsync(
            usuarioId,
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
            usuarioId,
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
        Guid usuarioId,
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
                usuarioId,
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
                    usuarioId,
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
                    UsuarioId = usuarioId,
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
                    sessoes.Select(SessaoEstudoResponse.De).ToList()));
        }
        catch (DbUpdateException excecao)
            when (ErrosPostgreSql.EhViolacaoDeSobreposicaoDeSessao(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.SessaoSobreposta);
        }
        catch (DbUpdateException excecao)
            when (ErrosPostgreSql.EhDeadlock(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.Deadlock);
        }
        catch (InvalidOperationException excecao)
            when (ErrosPostgreSql.EhDeadlock(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.Deadlock);
        }
        catch (Exception excecao)
            when (ErrosPostgreSql.EhFalhaDeSerializacao(excecao))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return ConfirmarPlanejamentoSemanalResultado.Conflito(
                ConfirmarPlanejamentoSemanalStatus.FalhaDeSerializacao);
        }
    }

    // Isolamento (E3.3): a carga só enxerga dados do
    // proprietário; fingerprint, motivos e contadores da
    // proposta passam a refletir apenas os dados dele.
    private async Task<DadosPlanejamento> CarregarDadosAsync(
        Guid usuarioId,
        DateOnly inicioSemana,
        CancellationToken cancellationToken)
    {
        var fimSemana = inicioSemana.AddDays(6);

        var demandas = await _dbContext.DemandasAcademicas
            .AsNoTracking()
            .Where(demanda =>
                demanda.UsuarioId == usuarioId &&
                (demanda.Situacao == SituacaoDemandaAcademica.Pendente ||
                demanda.Situacao == SituacaoDemandaAcademica.EmAndamento))
            .Include(demanda => demanda.Tarefas)
            .ToListAsync(cancellationToken);

        var disponibilidades = await _dbContext.DisponibilidadesEstudo
            .AsNoTracking()
            .Where(disponibilidade =>
                disponibilidade.UsuarioId == usuarioId &&
                disponibilidade.Data >= inicioSemana &&
                disponibilidade.Data <= fimSemana)
            .ToListAsync(cancellationToken);

        // Sessões ativas também suprimem a atividade vinculada quando sua data
        // está fora da semana; sessões antigas podem ainda cruzar a fronteira.
        var sessoesAtivas = await _dbContext.SessoesEstudo
            .AsNoTracking()
            .Where(sessao =>
                sessao.UsuarioId == usuarioId &&
                (sessao.Situacao == SituacaoSessaoEstudo.Planejada ||
                sessao.Situacao == SituacaoSessaoEstudo.EmAndamento))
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

    private sealed record DadosPlanejamento(
        IReadOnlyList<DemandaAcademica> Demandas,
        IReadOnlyList<DisponibilidadeEstudo> Disponibilidades,
        IReadOnlyList<SessaoEstudo> SessoesAtivas);
}
