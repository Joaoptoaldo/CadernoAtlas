namespace CadernoAtlas.Api.Contracts.Concursos;

public sealed record ConcursoOrigemExternaResponse(
    string CodigoFonte,
    string IdentificadorExterno,
    string NomeFonte,
    string? UrlFonte,
    string? UrlOrigem,
    string? UrlEditalOuPaginaOficial,
    string Licenca,
    string? UrlLicenca,
    string Atribuicao,
    DateOnly? DataReferenciaCatalogo,
    DateTimeOffset? CatalogoAtualizadoEm,
    DateTimeOffset ImportadoEmUtc
);
