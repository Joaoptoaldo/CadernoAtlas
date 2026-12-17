using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// Troca da própria senha (A2): endpoint autenticado com CSRF,
// usuário das claims, sessão renovada no sucesso e nenhuma
// alteração em falha. Cada cenário usa conta isolada criada
// pelo Identity, para não trocar a senha da conta
// compartilhada pela suíte.
public sealed class TrocaSenhaAutenticadaTests
{
    private const string SenhaOriginal = "Senha-Original-123!";
    private const string SenhaNova = "Senha-Nova-456!";

    private static async Task<(
        CustomWebApplicationFactory Factory, HttpClient Client)>
        CriarAnonimoAsync()
    {
        var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        return (factory, factory.CriarClienteAnonimo());
    }

    private static async Task<Usuario> CriarUsuarioAsync(
        CustomWebApplicationFactory factory, string email)
    {
        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var usuario = new Usuario
        {
            UserName = email,
            Email = email,
            EmailConfirmed = false,
            Nome = "Usuário da troca"
        };
        var resultado = await userManager.CreateAsync(
            usuario, SenhaOriginal);
        Assert.True(
            resultado.Succeeded,
            string.Join(
                "; ",
                resultado.Errors.Select(erro => erro.Description)));
        return usuario;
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
        requisicao.Headers.TryAddWithoutValidation("Cookie", cookieAuth);
        using var csrf = await client.SendAsync(requisicao);
        csrf.EnsureSuccessStatusCode();
        var cookieCsrf = ExtrairCookie(csrf, "CadernoAtlas.Antiforgery");
        var corpo = await csrf.Content.ReadFromJsonAsync<JsonElement>();
        var token = corpo.GetProperty("token").GetString()!;

        return (cookieAuth, cookieCsrf, token);
    }

    private static async Task<HttpResponseMessage> TrocarSenhaAsync(
        HttpClient client,
        string cookieAuth,
        string cookieCsrf,
        string? token,
        object corpo)
    {
        using var requisicao = new HttpRequestMessage(
            HttpMethod.Post, "/api/auth/trocar-senha")
        {
            Content = JsonContent.Create(corpo)
        };
        requisicao.Headers.TryAddWithoutValidation(
            "Cookie", $"{cookieAuth}; {cookieCsrf}");
        if (token is not null)
        {
            requisicao.Headers.TryAddWithoutValidation(
                "X-CSRF-TOKEN", token);
        }

        return await client.SendAsync(requisicao);
    }

    private static async Task AssertLoginAsync(
        HttpClient client, string email, string senha, bool funciona)
    {
        using var login = await client.PostAsJsonAsync(
            "/api/auth/login", new { email, senha });
        Assert.Equal(
            funciona
                ? HttpStatusCode.OK
                : HttpStatusCode.Unauthorized,
            login.StatusCode);
    }

    [Fact]
    public async Task TrocaValida_RenovaSessaoENovaSenhaAutentica()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        const string email = "troca-valida@cadernoatlas.local";
        var usuario = await CriarUsuarioAsync(factory, email);
        var stampAntes = usuario.SecurityStamp;
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        using var troca = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token,
            new { senhaAtual = SenhaOriginal, senhaNova = SenhaNova });

        Assert.Equal(HttpStatusCode.NoContent, troca.StatusCode);

        // Sessão renovada: novo cookie de autenticação emitido e
        // /me responde com ele, sem novo login.
        var cookieRenovado = ExtrairCookie(troca, "CadernoAtlas.Auth");
        Assert.NotEqual(cookieAuth, cookieRenovado);
        using var requisicaoMe = new HttpRequestMessage(
            HttpMethod.Get, "/api/auth/me");
        requisicaoMe.Headers.TryAddWithoutValidation(
            "Cookie", cookieRenovado);
        using var me = await client.SendAsync(requisicaoMe);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var userManager = scope.ServiceProvider
                .GetRequiredService<UserManager<Usuario>>();
            var atualizado = await userManager.FindByEmailAsync(email);
            Assert.NotNull(atualizado);
            Assert.NotEqual(stampAntes, atualizado!.SecurityStamp);
        }

        await AssertLoginAsync(client, email, SenhaOriginal, false);
        await AssertLoginAsync(client, email, SenhaNova, true);
    }

    [Fact]
    public async Task SenhaAtualIncorreta_400SemAlterar()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        const string email = "troca-atual-errada@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        using var troca = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token,
            new { senhaAtual = "Senha-Errada-123!", senhaNova = SenhaNova });

        Assert.Equal(HttpStatusCode.BadRequest, troca.StatusCode);
        var texto = await troca.Content.ReadAsStringAsync();
        var corpo = JsonDocument.Parse(texto).RootElement;
        Assert.Equal(
            "A senha atual está incorreta.",
            corpo.GetProperty("detail").GetString());
        Assert.DoesNotContain(SenhaNova, texto);
        await AssertLoginAsync(client, email, SenhaOriginal, true);
        await AssertLoginAsync(client, email, SenhaNova, false);
    }

    [Fact]
    public async Task SenhaNovaFraca_400ComRequisitosSemAlterar()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        const string email = "troca-fraca@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        using var troca = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token,
            new { senhaAtual = SenhaOriginal, senhaNova = "fraca" });

        Assert.Equal(HttpStatusCode.BadRequest, troca.StatusCode);
        var corpo = await troca.Content.ReadFromJsonAsync<JsonElement>();
        var detalhe = corpo.GetProperty("detail").GetString();
        Assert.Contains("requisitos", detalhe);
        Assert.Contains("pelo menos 6 caracteres", detalhe);
        await AssertLoginAsync(client, email, SenhaOriginal, true);
    }

    [Fact]
    public async Task SenhaNovaIgualAtual_400SemAlterar()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        const string email = "troca-igual@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        using var troca = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token,
            new { senhaAtual = SenhaOriginal, senhaNova = SenhaOriginal });

        Assert.Equal(HttpStatusCode.BadRequest, troca.StatusCode);
        var corpo = await troca.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            "A nova senha deve ser diferente da atual.",
            corpo.GetProperty("detail").GetString());
        await AssertLoginAsync(client, email, SenhaOriginal, true);
    }

    [Fact]
    public async Task Anonimo_401_SemCsrf_400()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        const string email = "troca-csrf@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);

        using var anonimo = await client.PostAsJsonAsync(
            "/api/auth/trocar-senha",
            new { senhaAtual = SenhaOriginal, senhaNova = SenhaNova });
        Assert.Equal(HttpStatusCode.Unauthorized, anonimo.StatusCode);

        var (cookieAuth, cookieCsrf, _) =
            await LoginECsrfAsync(client, email);
        using var semToken = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token: null,
            new { senhaAtual = SenhaOriginal, senhaNova = SenhaNova });
        Assert.Equal(HttpStatusCode.BadRequest, semToken.StatusCode);
        var corpo = await semToken.Content
            .ReadFromJsonAsync<JsonElement>();
        // Forma exata do 400 do antiforgery, como nas demais
        // escritas: o cliente Web renova o token e repete.
        Assert.Equal(
            "Bad Request", corpo.GetProperty("title").GetString());
        Assert.False(corpo.TryGetProperty("detail", out var detalhe));
        await AssertLoginAsync(client, email, SenhaOriginal, true);
    }

    [Fact]
    public async Task CorpoComOutroUsuario_TrocaSomenteODasClaims()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        const string emailA = "troca-claims-a@cadernoatlas.local";
        const string emailB = "troca-claims-b@cadernoatlas.local";
        await CriarUsuarioAsync(factory, emailA);
        var usuarioB = await CriarUsuarioAsync(factory, emailB);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, emailA);

        // Campos extras apontando para B são ignorados: quem
        // troca é o usuário das claims da sessão de A.
        using var troca = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token,
            new
            {
                senhaAtual = SenhaOriginal,
                senhaNova = SenhaNova,
                email = emailB,
                usuarioId = usuarioB.Id
            });

        Assert.Equal(HttpStatusCode.NoContent, troca.StatusCode);
        await AssertLoginAsync(client, emailA, SenhaNova, true);
        await AssertLoginAsync(client, emailB, SenhaOriginal, true);
        await AssertLoginAsync(client, emailB, SenhaNova, false);
    }

    [Fact]
    public async Task CamposVazios_400DeValidacao()
    {
        var (factory, client) = await CriarAnonimoAsync();
        await using var _ = factory;
        using var __ = client;
        const string email = "troca-vazia@cadernoatlas.local";
        await CriarUsuarioAsync(factory, email);
        var (cookieAuth, cookieCsrf, token) =
            await LoginECsrfAsync(client, email);

        using var troca = await TrocarSenhaAsync(
            client, cookieAuth, cookieCsrf, token,
            new { senhaAtual = "", senhaNova = "" });

        Assert.Equal(HttpStatusCode.BadRequest, troca.StatusCode);
        await AssertLoginAsync(client, email, SenhaOriginal, true);
    }
}
