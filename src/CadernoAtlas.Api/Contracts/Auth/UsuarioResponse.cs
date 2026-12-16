namespace CadernoAtlas.Api.Contracts.Auth;

public sealed record UsuarioResponse(
    Guid Id,
    string Email,
    string? Nome
);
