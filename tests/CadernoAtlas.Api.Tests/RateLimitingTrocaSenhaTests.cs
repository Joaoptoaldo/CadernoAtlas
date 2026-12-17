using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// Rate limiting da troca da própria senha: cota por usuário
// autenticado e IP, 429 sem bloquear a conta e independência
// entre usuários e IPs. Sem PostgreSQL: o limitador é em
// memória e as contas são criadas pelo Identity no SQLite.
public sealed class RateLimitingTrocaSenhaTests
{
    private const string SenhaOriginal = "Senha-Original-123!";
    private const string SenhaNova = "Senha-Nova-456!";
    private const string SenhaErrada = "Senha-Errada-123!";

    private static async Task CriarUsuarioAsync(
        CustomWebApplicationFactory factory, string email)
    {
        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var resultado = await userManager.CreateAsync(
            new Usuario
            {
                UserName = email,
                Email = email,
                EmailConfirmed = false,
                Nome = "Usuário do limite"
            },
            SenhaOriginal);
        Assert.True(
            resultado.Succeeded,
            string.Join(
                "; ",
                resultado.Errors.Select(erro => erro.Description)));
    }

    private static string ExtrairCookie(
        HttpResponseMessage resposta, string nome)
    {
        foreach (var valor in resposta.Headers.GetValues("Set-Cookie"))
        {
            var par = valor.Split(';')[0];
            if (par.StartsWith(nome + "=", StringComparison.Ordinal))
            {
                return par;
            }
        }

        throw new InvalidOperationException(
            $"Cookie {nome} não emitido.");
    }

    private static async Task<(
        string CookieAuth, string CookieCsrf, string Token)>
        LoginECsrfAsync(HttpClient client, string email)
    {
        using var login = await client.PostAsJsonAsync(
            "/api/auth/login",
            new { email, senha = SenhaOriginal });
        login.EnsureSuccessStatusCode();
        var cookieAuth = ExtrairCookie(login, "CadernoAtlas.Auth");

        using var requisicao = new HttpRequestMessage(
            HttpMethod.Get, "/api/auth/csrf");
        requisicao.Headers.TryAddWithoutValidation(
            "Cookie", cookieAuth);
        using var csrf = await client.SendAsync(requisicao);
        csrf.EnsureSuccessStatusCode();
        var cookieCsrf = ExtrairCookie(
            csrf, "CadernoAtlas.Antiforgery");
        var corpo = await csrf.Content.ReadFromJsonAsync<JsonElement>();
        return (
            cookieAuth,
            cookieCsrf,
            corpo.GetProperty("token").GetString()!);
    }

    private static async Task<HttpResponseMessage> TrocarSenhaAsync(
        HttpClient client,
        string cookieAuth,
        string cookieCsrf,
        string token,
        string senhaAtual,
        string? forwardedFor = null)
    {
        using var requisicao = new HttpRequestMessage(
            HttpMethod.Post, "/api/auth/trocar-senha")
        {
            Content = JsonContent.Create(
                new { senhaAtual, senhaNova = SenhaNova })
        };
        requisicao.Headers.TryAddWithoutValidation(
            "Cookie", $"{cookieAuth}; {cookieCsrf}");
        requisicao.Headers.TryAddWithoutValidation(
            "X-CSRF-TOKEN", token);
        if (forwardedFor is not null)
        {
            requisicao.Headers.TryAddWithoutValidation(
                "X-Forwarded-For", forwardedFor);
        }

        return await client.SendAsync(requisicao);
    }

    private static async Task EstourarCotaAsync(
        HttpClient client,
        string cookieAuth,
        string cookieCsrf,
        string token,
        int limite,
        string? forwardedFor = null)
    {
        for (var i = 0; i < limite; i++)
        {
            using var dentro = await TrocarSenhaAsync(
                client, cookieAuth, cookieCsrf, token,
                SenhaErrada, forwardedFor);
            Assert.Equal(HttpStatusCode.BadRequest, dentro.StatusCode);
        }
    }

    [Fact]
    public async Task EstourarCota_429ProblemDetailsSemBloquearConta()
    {
        await using var factory = new CustomWebApplicationFactory(
            limiteTrocarSenha: 3);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();
        const string email = "limite-troca@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        await EstourarCotaAsync(
            client, cookieAuth, cookieCsrf, token, 3);

        // Mesmo com a senha atual correta, a quarta tentativa é
        // rejeitada antes do controller.
        using var rejeitado = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token, SenhaOriginal);
        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitado.StatusCode);
        Assert.Equal(
            "application/problem+json",
            rejeitado.Content.Headers.ContentType?.MediaType);
        Assert.True(rejeitado.Headers.TryGetValues(
            "Retry-After", out var retryAfter));
        Assert.InRange(int.Parse(retryAfter.Single()), 1, 300);
        var corpo = await rejeitado.Content
            .ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            "Muitas tentativas de troca de senha.",
            corpo.GetProperty("title").GetString());
        Assert.Equal(429, corpo.GetProperty("status").GetInt32());

        // Nem as falhas da troca nem o 429 alimentam o lockout:
        // contador zerado, sem bloqueio e login normal.
        using (var scope = factory.Services.CreateScope())
        {
            var userManager = scope.ServiceProvider
                .GetRequiredService<UserManager<Usuario>>();
            var usuario = await userManager.FindByEmailAsync(email);
            Assert.NotNull(usuario);
            Assert.Equal(0, usuario!.AccessFailedCount);
            Assert.Null(usuario.LockoutEnd);
            Assert.False(
                await userManager.IsLockedOutAsync(usuario));
        }

        using var login = await client.PostAsJsonAsync(
            "/api/auth/login",
            new { email, senha = SenhaOriginal });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [Fact]
    public async Task ValoresDeProducao_DezPassamDecimaPrimeira429()
    {
        // limiteTrocarSenha null: vale o appsettings (10/5 min).
        await using var factory = new CustomWebApplicationFactory(
            limiteTrocarSenha: null);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();
        const string email = "limite-troca-prod@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        await EstourarCotaAsync(
            client, cookieAuth, cookieCsrf, token, 10);

        using var rejeitado = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token, SenhaErrada);
        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitado.StatusCode);
    }

    [Fact]
    public async Task OutroUsuarioMesmoIp_CotaIndependente()
    {
        await using var factory = new CustomWebApplicationFactory(
            limiteTrocarSenha: 2);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();
        const string emailA = "limite-troca-a@cadernoatlas.local";
        const string emailB = "limite-troca-b@cadernoatlas.local";
        await CriarUsuarioAsync(factory, emailA);
        await CriarUsuarioAsync(factory, emailB);
        var a = await LoginECsrfAsync(client, emailA);
        var b = await LoginECsrfAsync(client, emailB);

        await EstourarCotaAsync(
            client, a.CookieAuth, a.CookieCsrf, a.Token, 2);
        using var rejeitadoA = await TrocarSenhaAsync(
            client, a.CookieAuth, a.CookieCsrf, a.Token, SenhaErrada);
        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitadoA.StatusCode);

        // B, no mesmo IP, ainda tem a própria cota.
        using var tentativaB = await TrocarSenhaAsync(
            client, b.CookieAuth, b.CookieCsrf, b.Token, SenhaErrada);
        Assert.Equal(
            HttpStatusCode.BadRequest, tentativaB.StatusCode);
    }

    [Fact]
    public async Task MesmoUsuarioOutroIp_CotaIndependente()
    {
        await using var factory = new CustomWebApplicationFactory(
            limiteTrocarSenha: 2,
            forwardedHeaders: true,
            proxyConhecido: "127.0.0.1");
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();
        const string email = "limite-troca-ip@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        await EstourarCotaAsync(
            client, cookieAuth, cookieCsrf, token, 2,
            forwardedFor: "203.0.113.10");
        using var rejeitado = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token, SenhaErrada,
            forwardedFor: "203.0.113.10");
        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitado.StatusCode);

        using var outroIp = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token, SenhaErrada,
            forwardedFor: "203.0.113.20");
        Assert.Equal(HttpStatusCode.BadRequest, outroIp.StatusCode);
    }

    [Fact]
    public async Task SpoofingIgnorado_RotacionarForwardedForNaoEscapa()
    {
        await using var factory = new CustomWebApplicationFactory(
            limiteTrocarSenha: 2);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();
        const string email = "limite-troca-spoof@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        for (var i = 0; i < 2; i++)
        {
            using var dentro = await TrocarSenhaAsync(
                client, cookieAuth, cookieCsrf, token, SenhaErrada,
                forwardedFor: $"203.0.113.{10 + i}");
            Assert.Equal(HttpStatusCode.BadRequest, dentro.StatusCode);
        }

        using var rejeitado = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token, SenhaErrada,
            forwardedFor: "203.0.113.99");
        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitado.StatusCode);
    }

    [Fact]
    public async Task Anonimo_NaoConsomeCotaDoAutenticado()
    {
        await using var factory = new CustomWebApplicationFactory(
            limiteTrocarSenha: 2);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();
        const string email = "limite-troca-anon@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);

        for (var i = 0; i < 3; i++)
        {
            using var anonimo = await client.PostAsJsonAsync(
                "/api/auth/trocar-senha",
                new { senhaAtual = SenhaErrada, senhaNova = SenhaNova });
            Assert.Equal(
                i < 2
                    ? HttpStatusCode.Unauthorized
                    : HttpStatusCode.TooManyRequests,
                anonimo.StatusCode);
        }

        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);
        using var tentativa = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token, SenhaErrada);
        Assert.Equal(HttpStatusCode.BadRequest, tentativa.StatusCode);
    }

    [Fact]
    public void ConfiguracaoInvalida_DerrubaSubida()
    {
        using var factory = new CustomWebApplicationFactory(
            limiteTrocarSenha: 0);
        Assert.ThrowsAny<Exception>(() => factory.CreateClient());
    }

    [Fact]
    public void ChaveParticao_CombinaUsuarioEIpNormalizado()
    {
        var usuarioId = Guid.NewGuid();
        var usuario = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(
                ClaimTypes.NameIdentifier, usuarioId.ToString())],
            authenticationType: "Teste"));

        Assert.Equal(
            $"{usuarioId:N}|2001:db8:abcd:1234::/64",
            RateLimitingLoginExtensions.ChaveParticaoTrocarSenha(
                usuario,
                IPAddress.Parse(
                    "2001:db8:abcd:1234:5678:9abc:def0:1234")));
        Assert.Equal(
            "anonimo|203.0.113.10",
            RateLimitingLoginExtensions.ChaveParticaoTrocarSenha(
                new ClaimsPrincipal(new ClaimsIdentity()),
                IPAddress.Parse("::ffff:203.0.113.10")));
    }
}
