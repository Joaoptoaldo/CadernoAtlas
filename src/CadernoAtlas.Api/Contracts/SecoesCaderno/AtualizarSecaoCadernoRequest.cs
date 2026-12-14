using System.ComponentModel.DataAnnotations;

namespace CadernoAtlas.Api.Contracts.SecoesCaderno;

public sealed class AtualizarSecaoCadernoRequest : IValidatableObject
{
    [Required]
    public string Titulo { get; init; } = string.Empty;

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
    }

    // Conta caracteres Unicode (code points), não unidades UTF-16:
    // um emoji fora do BMP vale 1 caractere, como no varchar do banco.
    private static int ContarCaracteres(string texto)
    {
        return texto.EnumerateRunes().Count();
    }
}
