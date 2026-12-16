using System.Security.Claims;

namespace CadernoAtlas.Api.Extensions;

/// <summary>
/// Extensões para ClaimsPrincipal, permitindo obter informações
/// do usuário autenticado de forma segura e consistente.
/// </summary>
public static class ClaimsPrincipalExtensions
{
    /// <summary>
    /// Obtém o identificador do usuário autenticado a partir do ClaimsPrincipal. 
    /// O proprietário vem da identidade validada no servidor (cookie do Identity), nunca do corpo da requisição.
    /// </summary>
    /// <param name="usuario">O usuário autenticado.</param>
    /// <returns>O identificador do usuário autenticado.</returns>
    /// <exception cref="InvalidOperationException">
    /// Lançada quando o usuário não está autenticado ou quando a
    /// identidade não possui um identificador válido.
    /// </exception>
    public static Guid ObterUsuarioId(this ClaimsPrincipal usuario)
    {
        if (usuario.Identity?.IsAuthenticated != true)
        {
            throw new InvalidOperationException(
                "A operação exige um usuário autenticado.");
        }

        var valor = usuario.FindFirstValue(ClaimTypes.NameIdentifier);

        if (!Guid.TryParse(valor, out var usuarioId)
            || usuarioId == Guid.Empty)
        {
            throw new InvalidOperationException(
                "A identidade autenticada não possui um UsuarioId válido.");
        }

        return usuarioId;
    }
}
