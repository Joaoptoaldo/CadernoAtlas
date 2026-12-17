using CadernoAtlas.Api.Contracts.Auth;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using CadernoAtlas.Api.Extensions;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Controlador de autenticação e sessão do usuário.
/// Permite login, logout, consulta da conta atual e emissão do token antiforgery.
/// </summary>
[ApiController]
[Route("api/auth")]
public sealed class AuthController : ControllerBase
{
    private readonly UserManager<Usuario> _userManager;
    private readonly SignInManager<Usuario> _signInManager;
    private readonly IAntiforgery _antiforgery;

    public AuthController(
        UserManager<Usuario> userManager,
        SignInManager<Usuario> signInManager,
        IAntiforgery antiforgery)
    {
        _userManager = userManager;
        _signInManager = signInManager;
        _antiforgery = antiforgery;
    }

    // Login é o único endpoint de escrita sem token antiforgery:
    // ainda não existe sessão nem cookie para proteger.
    [AllowAnonymous]
    [IgnoreAntiforgeryToken]
    [EnableRateLimiting(RateLimitingLoginExtensions.PoliticaLogin)]
    [ProducesResponseType(typeof(UsuarioResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status429TooManyRequests)]
    [HttpPost("login")]
    public async Task<ActionResult<UsuarioResponse>> Login(
        LoginRequest request,
        CancellationToken cancellationToken)
    {
        // Localiza por e-mail explicitamente, sem depender de
        // UserName == Email.
        var usuario = await _userManager.FindByEmailAsync(request.Email);

        if (usuario is null)
        {
            return CredenciaisInvalidas();
        }

        var resultado = await _signInManager.PasswordSignInAsync(
            usuario,
            request.Senha,
            isPersistent: true,
            lockoutOnFailure: true);

        // Falha uniforme: e-mail inexistente, senha incorreta e
        // conta bloqueada retornam o mesmo 401, sem revelar se a
        // conta existe. O bloqueio fica registrado no Identity.
        if (!resultado.Succeeded)
        {
            return CredenciaisInvalidas();
        }

        return Ok(ParaResposta(usuario));
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        await _signInManager.SignOutAsync();
        return NoContent();
    }

    [HttpGet("me")]
    public async Task<ActionResult<UsuarioResponse>> Me()
    {
        var usuario = await _userManager.GetUserAsync(User);

        if (usuario is null)
        {
            return Unauthorized();
        }

        return Ok(ParaResposta(usuario));
    }

    // Emite o cookie antiforgery e devolve o token de requisição
    // para o cliente guardar em memória e enviar em X-CSRF-TOKEN
    // nas operações de escrita.
    [HttpGet("csrf")]
    public IActionResult Csrf()
    {
        var tokens = _antiforgery.GetAndStoreTokens(HttpContext);
        return Ok(new { token = tokens.RequestToken });
    }

    private ActionResult<UsuarioResponse> CredenciaisInvalidas()
    {
        return Problem(
            title: "Credenciais inválidas.",
            detail: "E-mail ou senha incorretos.",
            statusCode: StatusCodes.Status401Unauthorized);
    }

    private static UsuarioResponse ParaResposta(Usuario usuario)
    {
        return new UsuarioResponse(
            usuario.Id,
            usuario.Email ?? string.Empty,
            usuario.Nome);
    }
}
