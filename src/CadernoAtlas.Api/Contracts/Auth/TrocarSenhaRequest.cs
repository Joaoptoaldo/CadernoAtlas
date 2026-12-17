using System.ComponentModel.DataAnnotations;

namespace CadernoAtlas.Api.Contracts.Auth;

// Troca da própria senha (A2): o usuário vem das claims da
// sessão, nunca do corpo — não há campo de e-mail nem de id
// para trocar a senha de outra conta por esta rota.
public sealed class TrocarSenhaRequest
{
    [Required(ErrorMessage = "Informe a senha atual.")]
    [StringLength(256, ErrorMessage = "A senha atual é longa demais.")]
    public string SenhaAtual { get; init; } = string.Empty;

    [Required(ErrorMessage = "Informe a nova senha.")]
    [StringLength(256, ErrorMessage = "A nova senha é longa demais.")]
    public string SenhaNova { get; init; } = string.Empty;
}
