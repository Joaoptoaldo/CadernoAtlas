using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Contracts.Auth;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

public sealed class AuthTests
{
    private static async Task<(CustomWebApplicationFactory Factory, HttpClient Client)>
        CriarAnonimoAsync()
    {
        var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        return (factory, factory.CriarClienteAnonimo());
    }

    private static Task<HttpResponseMessage> LoginAsync(
        HttpClient client, string email, string senha)
    {
        return client.PostAsJsonAsync(
            "/api/auth/login", new { email, senha });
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

        throw new InvalidOperationException($"Cookie {nome} não emitido.");
    }

    private static async Task<(string CookieAuth, string CookieCsrf, string Token)>
        LoginECsrfAsync(HttpClient client)
    {
        using var login = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            CustomWebApplicationFactory.SenhaTeste);
        login.EnsureSuccessStatusCode();
        var cookieAuth = ExtrairCookie(login, "CadernoAtlas.Auth");

        using var requisicao = new HttpRequestMessage(
            HttpMethod.Get, "/api/auth/csrf");
        requisicao.Headers.TryAddWithoutValidation("Cookie", cookieAuth);
        using var csrf = await client.SendAsync(requisicao);
        csrf.EnsureSuccessStatusCode();
        var cookieCsrf = ExtrairCookie(csrf, "CadernoAtlas.Antiforgery");
        var corpo = await csrf.Content.ReadFromJsonAsync<JsonElement>();
        var token = corpo.GetProperty("token").GetString()!;

        return (cookieAuth, cookieCsrf, token);
    }

    [Fact]
    public async Task LoginValido_EmiteCookieHttpOnlyEMeResponde()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;

        using var login = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            CustomWebApplicationFactory.SenhaTeste);

        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var usuario = await login.Content
            .ReadFromJsonAsync<UsuarioResponse>();
        Assert.NotNull(usuario);
        Assert.Equal(CustomWebApplicationFactory.EmailTeste, usuario!.Email);

        var setCookie = string.Join(
            ";", login.Headers.GetValues("Set-Cookie"));
        Assert.Contains("CadernoAtlas.Auth=", setCookie);
        Assert.Contains("httponly", setCookie.ToLowerInvariant());
        Assert.Contains("samesite=lax", setCookie.ToLowerInvariant());

        using var requisicao = new HttpRequestMessage(
            HttpMethod.Get, "/api/auth/me");
        requisicao.Headers.TryAddWithoutValidation(
            "Cookie", ExtrairCookie(login, "CadernoAtlas.Auth"));
        using var me = await client.SendAsync(requisicao);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
    }

    [Fact]
    public async Task LoginInvalido_RespostaUniforme()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;

        using var senhaErrada = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            "Senha-Errada-123!");
        using var emailInexistente = await LoginAsync(
            client,
            "ninguem@cadernoatlas.local",
            CustomWebApplicationFactory.SenhaTeste);

        Assert.Equal(HttpStatusCode.Unauthorized, senhaErrada.StatusCode);
        Assert.Equal(
            HttpStatusCode.Unauthorized, emailInexistente.StatusCode);
        // Mesmo corpo, exceto o traceId de cada requisição.
        var corpoSenha = await senhaErrada.Content
            .ReadFromJsonAsync<JsonElement>();
        var corpoEmail = await emailInexistente.Content
            .ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            corpoSenha.GetProperty("title").GetString(),
            corpoEmail.GetProperty("title").GetString());
        Assert.Equal(
            corpoSenha.GetProperty("detail").GetString(),
            corpoEmail.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task DominioAnonimo_401_HealthAnonimo_200_Register_404()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;

        using var dominio = await client.GetAsync("/api/cadernos");
        Assert.Equal(HttpStatusCode.Unauthorized, dominio.StatusCode);

        using var health = await client.GetAsync("/health/live");
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);

        using var register = await client.PostAsJsonAsync(
            "/register",
            new { email = "novo@cadernoatlas.local", password = "Senha-123!" });
        Assert.Equal(HttpStatusCode.NotFound, register.StatusCode);
    }

    [Fact]
    public async Task EscritaSemCsrf_400_ComCsrf_Cria()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        var (cookieAuth, cookieCsrf, token) = await LoginECsrfAsync(client);

        using var semToken = new HttpRequestMessage(
            HttpMethod.Post, "/api/cadernos")
        {
            Content = JsonContent.Create(new { titulo = "Caderno CSRF" })
        };
        semToken.Headers.TryAddWithoutValidation(
            "Cookie", $"{cookieAuth}; {cookieCsrf}");
        using var respostaSem = await client.SendAsync(semToken);
        Assert.Equal(HttpStatusCode.BadRequest, respostaSem.StatusCode);
        
        // O 400 do antiforgery é o ProblemDetails genérico do
        // framework: título "Bad Request", sem detail e sem
        // errors. É essa forma exata — e não apenas a ausência de
        // errors — que permite ao cliente Web renovar o token e
        // repetir a escrita uma vez, sem confundir com um 400 de
        // validação ou de domínio, que sempre trazem errors ou
        // detail próprios.
        var corpoSem = await respostaSem.Content
            .ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            "Bad Request",
            corpoSem.GetProperty("title").GetString());
        Assert.Equal(400, corpoSem.GetProperty("status").GetInt32());
        Assert.False(corpoSem.TryGetProperty("detail", out var detalhe));
        Assert.False(corpoSem.TryGetProperty("errors", out var erros));

        using var comToken = new HttpRequestMessage(
            HttpMethod.Post, "/api/cadernos")
        {
            Content = JsonContent.Create(new { titulo = "Caderno CSRF" })
        };
        comToken.Headers.TryAddWithoutValidation(
            "Cookie", $"{cookieAuth}; {cookieCsrf}");
        comToken.Headers.TryAddWithoutValidation("X-CSRF-TOKEN", token);
        using var respostaCom = await client.SendAsync(comToken);
        Assert.Equal(HttpStatusCode.Created, respostaCom.StatusCode);
    }

    [Fact]
    public async Task Logout_ExigeCsrf_EInvalidaSessao()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        var (cookieAuth, cookieCsrf, token) = await LoginECsrfAsync(client);

        using var semToken = new HttpRequestMessage(
            HttpMethod.Post, "/api/auth/logout");
        semToken.Headers.TryAddWithoutValidation(
            "Cookie", $"{cookieAuth}; {cookieCsrf}");
        using var respostaSem = await client.SendAsync(semToken);
        Assert.Equal(HttpStatusCode.BadRequest, respostaSem.StatusCode);

        using var comToken = new HttpRequestMessage(
            HttpMethod.Post, "/api/auth/logout");
        comToken.Headers.TryAddWithoutValidation(
            "Cookie", $"{cookieAuth}; {cookieCsrf}");
        comToken.Headers.TryAddWithoutValidation("X-CSRF-TOKEN", token);
        using var respostaCom = await client.SendAsync(comToken);
        Assert.Equal(HttpStatusCode.NoContent, respostaCom.StatusCode);

        using var me = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);
    }

    [Fact]
    public async Task Lockout_AposCincoFalhas_RespostaUniforme()
    {
        // Usuário isolado: o bloqueio não contamina a conta
        // compartilhada pela suíte.
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;

        const string email = "lockout@cadernoatlas.local";
        const string senha = "Senha-Lockout-123!";
        using (var scope = factory.Services.CreateScope())
        {
            var userManager = scope.ServiceProvider
                .GetRequiredService<UserManager<Usuario>>();
            var resultado = await userManager.CreateAsync(
                new Usuario
                {
                    UserName = email,
                    Email = email,
                    EmailConfirmed = true
                },
                senha);
            Assert.True(resultado.Succeeded);
        }

        for (var tentativa = 0; tentativa < 5; tentativa++)
        {
            using var falha = await LoginAsync(
                client, email, "Senha-Errada-123!");
            Assert.Equal(HttpStatusCode.Unauthorized, falha.StatusCode);
        }

        // Mesmo com a senha correta, a conta bloqueada recebe o
        // mesmo 401 genérico.
        using var bloqueado = await LoginAsync(client, email, senha);
        Assert.Equal(HttpStatusCode.Unauthorized, bloqueado.StatusCode);
    }
}
