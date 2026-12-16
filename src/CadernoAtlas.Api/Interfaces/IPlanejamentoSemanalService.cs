using CadernoAtlas.Api.Contracts.PlanejamentoSemanal;

namespace CadernoAtlas.Api.Interfaces;

/// <summary>
/// Coordena a prévia e a confirmação do planejamento semanal:
/// carrega os dados de origem, delega o cálculo ao
/// <see cref="PlanejadorSemanal"/> e, na confirmação, revalida a
/// proposta e persiste as sessões em transação serializável.
/// </summary>
public interface IPlanejamentoSemanalService
{
    Task<PlanejamentoSemanalResponse> ObterPreviaAsync(
        Guid usuarioId,
        DateOnly inicioSemana,
        CancellationToken cancellationToken);

    Task<ConfirmarPlanejamentoSemanalResultado> ConfirmarAsync(
        Guid usuarioId,
        DateOnly inicioSemana,
        DateTimeOffset agoraOriginal,
        string? propostaId,
        IReadOnlyList<AlocacaoPlanejamentoResponse> alocacoes,
        CancellationToken cancellationToken);
}

/// <summary>
/// Desfecho da confirmação de uma proposta de planejamento.
/// Conflitos esperados são representados aqui, sem exceção e sem
/// conhecimento de HTTP; a tradução para a resposta é do controller.
/// </summary>
public enum ConfirmarPlanejamentoSemanalStatus
{
    Confirmado,
    PropostaDesatualizada,
    SessaoSobreposta,
    Deadlock,
    FalhaDeSerializacao
}

public sealed record ConfirmarPlanejamentoSemanalResultado(
    ConfirmarPlanejamentoSemanalStatus Status,
    ConfirmarPlanejamentoSemanalResponse? Resposta)
{
    public static ConfirmarPlanejamentoSemanalResultado Confirmado(
        ConfirmarPlanejamentoSemanalResponse resposta)
    {
        return new ConfirmarPlanejamentoSemanalResultado(
            ConfirmarPlanejamentoSemanalStatus.Confirmado,
            resposta);
    }

    public static ConfirmarPlanejamentoSemanalResultado Conflito(
        ConfirmarPlanejamentoSemanalStatus status)
    {
        return new ConfirmarPlanejamentoSemanalResultado(
            status,
            null);
    }
}
