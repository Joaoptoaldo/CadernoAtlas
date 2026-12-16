namespace CadernoAtlas.Api.Models;

public sealed class ConcursoOrigemExterna
{
    public int Id { get; set; }

    public Guid UsuarioId { get; set; }

    public Usuario Usuario { get; set; } = null!;

    public int ConcursoId { get; set; }

    public Concurso Concurso { get; set; } = null!;

    // identificador estável do provedor, por exemplo: "vagalix"
    public string CodigoFonte { get; set; } = string.Empty;

    // identificador do registro no catálogo externo, por exemplo, o slug
    public string IdentificadorExterno { get; set; } = string.Empty;

    public string NomeFonte { get; set; } = string.Empty;

    public string? UrlFonte { get; set; }

    public string? UrlOrigem { get; set; }

    public string? UrlEditalOuPaginaOficial { get; set; }

    public string Licenca { get; set; } = string.Empty;

    public string? UrlLicenca { get; set; }

    public string Atribuicao { get; set; } = string.Empty;

    public DateOnly? DataReferenciaCatalogo { get; set; }

    public DateTimeOffset? CatalogoAtualizadoEm { get; set; }

    public DateTimeOffset ImportadoEmUtc { get; set; }
        = DateTimeOffset.UtcNow;
}