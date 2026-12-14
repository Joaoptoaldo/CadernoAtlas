namespace CadernoAtlas.Api.Models;

public class AnotacaoCaderno
{
    public int Id { get; set; }

    public int SecaoCadernoId { get; set; }

    public SecaoCaderno SecaoCaderno { get; set; } = null!;

    public string Titulo { get; set; } = string.Empty;

    public string ConteudoMarkdown { get; set; } = string.Empty;

    public DateTime CriadoEm { get; set; } = DateTime.UtcNow;

    public DateTime AtualizadoEm { get; set; } = DateTime.UtcNow;
}
