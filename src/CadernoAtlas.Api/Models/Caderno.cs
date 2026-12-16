
namespace CadernoAtlas.Api.Models;

public class Caderno
{
    public int Id { get; set; }

    public Guid UsuarioId { get; set; }

    public Usuario Usuario { get; set; } = null!;

    public string Titulo { get; set; } = string.Empty;

    public string? Descricao { get; set; }

    public DateTime CriadoEm { get; set; } = DateTime.UtcNow;

    public ICollection<SecaoCaderno> Secoes { get; set; }
        = new List<SecaoCaderno>();
}
