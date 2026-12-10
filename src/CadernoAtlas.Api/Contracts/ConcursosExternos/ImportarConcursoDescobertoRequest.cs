using System.ComponentModel.DataAnnotations;

namespace CadernoAtlas.Api.Contracts.ConcursosExternos;

/// <summary>
/// Dados internos revisados pelo usuário antes da importação de uma descoberta externa.
/// </summary>
public sealed class ImportarConcursoDescobertoRequest
{
    [Required]
    [StringLength(150, MinimumLength = 2)]
    public string Nome { get; init; } = string.Empty;

    [Required]
    [StringLength(150, MinimumLength = 2)]
    public string Orgao { get; init; } = string.Empty;

    [StringLength(100)]
    public string? Banca { get; init; }

    [StringLength(50)]
    public string? NumeroEdital { get; init; }

    public DateOnly? DataPublicacao { get; init; }

    public DateOnly? DataProva { get; init; }
}
