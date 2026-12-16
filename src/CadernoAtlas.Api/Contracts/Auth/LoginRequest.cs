using System.ComponentModel.DataAnnotations;

namespace CadernoAtlas.Api.Contracts.Auth;

public sealed class LoginRequest
{
    [Required]
    [EmailAddress]
    [StringLength(256)]
    public string Email { get; init; } = string.Empty;

    [Required]
    [StringLength(256)]
    public string Senha { get; init; } = string.Empty;
}
