namespace CadernoAtlas.Api.Models;

public class SecaoCaderno
{
    public int Id { get; set; }

    public int CadernoId { get; set; }

    public Caderno Caderno { get; set; } = null!;

    public string Titulo { get; set; } = string.Empty;

    public DateTime CriadoEm { get; set; } = DateTime.UtcNow;

    public DateTime AtualizadoEm { get; set; } = DateTime.UtcNow;

    public ICollection<AnotacaoCaderno> Anotacoes { get; set; }
        = new List<AnotacaoCaderno>();
}
