namespace CadernoAtlas.Api.Contracts.ConcursosExternos;

/// <summary>
/// Representa um concurso encontrado em um catálogo externo.
/// Não representa um concurso cadastrado no banco do CadernoAtlas.
/// </summary>
public sealed record ConcursoDescobertoResponse(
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
    string? UrlOrigem,
    string? UrlEditalOuPaginaOficial,
    DateOnly? ConferidoEm
);
