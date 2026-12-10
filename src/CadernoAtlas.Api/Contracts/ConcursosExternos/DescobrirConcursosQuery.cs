using System.ComponentModel.DataAnnotations;

namespace CadernoAtlas.Api.Contracts.ConcursosExternos;

/// <summary>
/// Parâmetros de pesquisa e paginação do catálogo externo de concursos.
/// </summary>
public sealed class DescobrirConcursosQuery
{
    [StringLength(100)]
    public string? Termo { get; init; }

    [RegularExpression("^[a-zA-Z]{2}$", ErrorMessage = "UF deve conter a sigla de dois caracteres.")]
    public string? Uf { get; init; }

    [StringLength(100)]
    public string? Banca { get; init; }

    [StringLength(20)]
    public string? Escolaridade { get; init; }

    [Range(1, int.MaxValue)]
    public int Pagina { get; init; } = 1;

    [Range(1, 50)]
    public int TamanhoPagina { get; init; } = 20;
}
