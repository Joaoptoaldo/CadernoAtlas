namespace CadernoAtlas.Api.Services.ConcursosExternos;

/// <summary>
/// Representa um concurso encontrado em uma fonte externa, sem convertê-lo
/// automaticamente em um registro interno do CadernoAtlas.
/// </summary>
public sealed record ConcursoDescoberto(
    string IdentificadorExterno,
    string Orgao,
    string? Esfera,
    string? Uf,
    string? Cidade,
    string? Banca,
    int? Vagas,
    bool CadastroReserva,
    decimal? SalarioMinimo,
    decimal? SalarioMaximo,
    decimal? TaxaMinima,
    decimal? TaxaMaxima,
    IReadOnlyList<string> Niveis,
    DateOnly? DataInicioInscricoes,
    DateOnly? DataFimInscricoes,
    DateOnly? DataProva,
    Uri? UrlOrigem,
    Uri? UrlEditalOuPaginaOficial,
    DateOnly? ConferidoEm);

/// <summary>
/// Metadados de proveniência e atualização do catálogo consultado.
/// </summary>
public sealed record MetadadosCatalogoConcursos(
    string Fonte,
    Uri? UrlFonte,
    string Licenca,
    Uri? UrlLicenca,
    string Atribuicao,
    DateOnly? DataReferencia,
    DateTimeOffset? AtualizadoEm,
    int TotalInformado);

public sealed record CatalogoConcursosExternos(
    MetadadosCatalogoConcursos Metadados,
    IReadOnlyList<ConcursoDescoberto> Concursos);
