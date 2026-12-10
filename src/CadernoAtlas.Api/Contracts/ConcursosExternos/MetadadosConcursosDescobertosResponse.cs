namespace CadernoAtlas.Api.Contracts.ConcursosExternos;

/// <summary>
/// Informa a origem, a licença e a atualização do catálogo externo consultado.
/// </summary>
public sealed record MetadadosConcursosDescobertosResponse(
    string Fonte,
    string? UrlFonte,
    string Licenca,
    string? UrlLicenca,
    string Atribuicao,
    DateOnly? DataReferencia,
    DateTimeOffset? AtualizadoEm,
    int TotalInformado
);
