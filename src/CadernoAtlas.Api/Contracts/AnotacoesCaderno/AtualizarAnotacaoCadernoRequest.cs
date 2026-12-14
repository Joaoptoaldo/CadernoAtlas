using System.ComponentModel.DataAnnotations;

namespace CadernoAtlas.Api.Contracts.AnotacoesCaderno;

public sealed class AtualizarAnotacaoCadernoRequest : IValidatableObject
{
    [Required]
    public string Titulo { get; init; } = string.Empty;

    [Required]
    public string ConteudoMarkdown { get; init; } = string.Empty;

    public IEnumerable<ValidationResult> Validate(
        ValidationContext validationContext)
    {
        if (Titulo.Contains('\0'))
        {
            yield return new ValidationResult(
                "O título não pode conter o caractere nulo.",
                new[] { nameof(Titulo) });
        }

        var titulo = Titulo.Trim();

        if (ContarCaracteres(titulo) is < 2 or > 150)
        {
            yield return new ValidationResult(
                "O título deve conter entre 2 e 150 caracteres após remover os espaços externos.",
                new[] { nameof(Titulo) });
        }

        if (ConteudoMarkdown.Contains('\0'))
        {
            yield return new ValidationResult(
                "O conteúdo não pode conter o caractere nulo.",
                new[] { nameof(ConteudoMarkdown) });
        }

        if (string.IsNullOrWhiteSpace(ConteudoMarkdown))
        {
            yield return new ValidationResult(
                "O conteúdo é obrigatório e não pode conter apenas espaços.",
                new[] { nameof(ConteudoMarkdown) });
        }
        else if (ContarCaracteres(ConteudoMarkdown) > 50000)
        {
            yield return new ValidationResult(
                "O conteúdo deve conter no máximo 50000 caracteres.",
                new[] { nameof(ConteudoMarkdown) });
        }
    }

    // Conta caracteres Unicode (code points), não unidades UTF-16:
    // um emoji fora do BMP vale 1 caractere, como no varchar do banco.
    private static int ContarCaracteres(string texto)
    {
        return texto.EnumerateRunes().Count();
    }
}
