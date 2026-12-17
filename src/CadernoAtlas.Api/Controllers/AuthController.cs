using CadernoAtlas.Api.Contracts.Auth;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Services;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Controlador de autenticação e sessão do usuário.
/// Permite login, logout, consulta da conta atual, troca da
/// própria senha e emissão do token antiforgery.
/// </summary>
[ApiController]
[Route("api/auth")]
public sealed class AuthController : ControllerBase
{
    // Instância vazia reutilizável: o PasswordHasher padrão não
    // usa dados do usuário no cálculo.
    private static readonly Usuario UsuarioFicticio = new();

    private readonly UserManager<Usuario> _userManager;
    private readonly SignInManager<Usuario> _signInManager;
    private readonly IAntiforgery _antiforgery;
    private readonly IPasswordHasher<Usuario> _passwordHasher;
    private readonly HashFicticioLogin _hashFicticio;

    public AuthController(
        UserManager<Usuario> userManager,
        SignInManager<Usuario> signInManager,
        IAntiforgery antiforgery,
        IPasswordHasher<Usuario> passwordHasher,
        HashFicticioLogin hashFicticio)
    {
        _userManager = userManager;
        _signInManager = signInManager;
        _antiforgery = antiforgery;
        _passwordHasher = passwordHasher;
        _hashFicticio = hashFicticio;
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

        // Verificação fictícia (D-RL-6): nos caminhos em que o
        // Identity não verificaria senha alguma, executa uma
        // verificação com o mesmo custo de PBKDF2 de uma senha
        // incorreta, para o tempo de resposta não revelar se a
        // conta existe. Exatamente uma verificação por tentativa
        // em todos os caminhos; resultado sempre descartado.
        if (usuario is null
            || string.IsNullOrEmpty(usuario.PasswordHash)
            || await _userManager.IsLockedOutAsync(usuario))
        {
            // Conta já bloqueada é detectada antes do sign-in:
            // se a própria tentativa atingir o limite de lockout,
            // a verificação real já aconteceu e nenhuma fictícia
            // é executada (sem PBKDF2 duplicado). Resta uma janela
            // residual de concorrência entre esta consulta e a
            // verificação interna do Identity, aceita e registrada.
            VerificarSenhaFicticia(request.Senha);
            return CredenciaisInvalidas();
        }

        var resultado = await _signInManager.PasswordSignInAsync(
            usuario,
            request.Senha,
            isPersistent: true,
            lockoutOnFailure: true);

        if (resultado.IsNotAllowed)
        {
            // Regras de acesso do Identity interromperam antes da
            // verificação de senha: complementa com a fictícia.
            VerificarSenhaFicticia(request.Senha);
        }

        // Falha uniforme: e-mail inexistente, senha incorreta e
        // conta bloqueada retornam o mesmo 401, sem revelar se a
        // conta existe. O bloqueio fica registrado no Identity.
        if (!resultado.Succeeded)
        {
            return CredenciaisInvalidas();
        }

        return Ok(ParaResposta(usuario));
    }

    // Troca da própria senha (A2): autenticada e com token
    // antiforgery, como qualquer escrita. O usuário vem das
    // claims da sessão, nunca do corpo. ChangePasswordAsync
    // valida a senha atual e aplica a política à nova; em
    // falha, nada é alterado. No sucesso, RefreshSignInAsync
    // renova o cookie com o novo security stamp, para a sessão
    // atual não cair na próxima revalidação. Sem recuperação:
    // quem não conhece a senha atual não usa esta rota. O
    // ChangePasswordAsync não alimenta o lockout do Identity,
    // então a rota tem rate limiting próprio por usuário e IP;
    // estourar a cota retorna 429 sem bloquear a conta.
    [EnableRateLimiting(RateLimitingLoginExtensions.PoliticaTrocarSenha)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status429TooManyRequests)]
    [HttpPost("trocar-senha")]
    public async Task<IActionResult> TrocarSenha(
        TrocarSenhaRequest request)
    {
        var usuarioId = User.ObterUsuarioId();
        var usuario = await _userManager.FindByIdAsync(
            usuarioId.ToString());

        if (usuario is null)
        {
            // Sessão válida para conta que não existe mais.
            return Problem(
                title: "Sessão inválida.",
                detail: "Entre novamente para continuar.",
                statusCode: StatusCodes.Status401Unauthorized);
        }

        if (string.Equals(
                request.SenhaAtual,
                request.SenhaNova,
                StringComparison.Ordinal))
        {
            return Problem(
                title: "Não foi possível trocar a senha.",
                detail: "A nova senha deve ser diferente da atual.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var resultado = await _userManager.ChangePasswordAsync(
            usuario, request.SenhaAtual, request.SenhaNova);

        if (!resultado.Succeeded)
        {
            return Problem(
                title: "Não foi possível trocar a senha.",
                detail: DescreverFalhaTrocaSenha(resultado),
                statusCode: StatusCodes.Status400BadRequest);
        }

        await _signInManager.RefreshSignInAsync(usuario);
        return NoContent();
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

    // Mensagens em português por código de erro do Identity,
    // sem exibir as descrições internas nem revelar nada além
    // do necessário para corrigir a tentativa. A senha atual
    // incorreta é dita como tal: quem chama já está autenticado
    // na própria conta, não há enumeração a proteger aqui.
    private static string DescreverFalhaTrocaSenha(
        IdentityResult resultado)
    {
        if (resultado.Errors.Any(
                erro => erro.Code == "PasswordMismatch"))
        {
            return "A senha atual está incorreta.";
        }

        var requisitos = new List<string>();
        foreach (var erro in resultado.Errors)
        {
            var requisito = erro.Code switch
            {
                "PasswordTooShort" =>
                    "pelo menos 6 caracteres",
                "PasswordRequiresNonAlphanumeric" =>
                    "um caractere não alfanumérico",
                "PasswordRequiresDigit" =>
                    "um número",
                "PasswordRequiresLower" =>
                    "uma letra minúscula",
                "PasswordRequiresUpper" =>
                    "uma letra maiúscula",
                "PasswordRequiresUniqueChars" =>
                    "caracteres mais variados",
                _ => null
            };

            if (requisito is not null
                && !requisitos.Contains(requisito))
            {
                requisitos.Add(requisito);
            }
        }

        return requisitos.Count > 0
            ? "A nova senha não atende aos requisitos: "
                + string.Join(", ", requisitos) + "."
            : "Confira a senha atual e a nova senha e tente novamente.";
    }

    private void VerificarSenhaFicticia(string senha)
    {
        _passwordHasher.VerifyHashedPassword(
            UsuarioFicticio, _hashFicticio.Hash, senha);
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
