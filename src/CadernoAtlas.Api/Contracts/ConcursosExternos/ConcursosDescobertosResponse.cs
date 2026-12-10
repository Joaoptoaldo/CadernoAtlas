namespace CadernoAtlas.Api.Contracts.ConcursosExternos;

/// <summary>
/// Resultado paginado de uma pesquisa no catálogo externo de concursos.
/// TotalFiltrado representa a quantidade após os filtros e antes da paginação.
/// </summary>
public sealed record ConcursosDescobertosResponse(
    MetadadosConcursosDescobertosResponse Metadados,
    int Pagina,
    int TamanhoPagina,
    int TotalFiltrado,
    int TotalPaginas,
    IReadOnlyList<ConcursoDescobertoResponse> Concursos
);
