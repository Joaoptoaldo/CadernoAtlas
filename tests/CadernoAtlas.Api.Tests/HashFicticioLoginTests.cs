using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// Prova estrutural da verificação fictícia de hash (D-RL-6),
// sem cronômetro: exatamente uma verificação de senha por
// tentativa em todos os caminhos da matriz aprovada. O
// decorador contador delega ao hasher real; Verify e Hash são
// contados à parte porque a geração inicial do hash fictício
// chama HashPassword uma vez na subida do host.
public sealed class HashFicticioLoginTests
{
    private static async Task<(
        CustomWebApplicationFactory Factory,
        HttpClient Client,
        PasswordHasherContador Contador)> CriarAsync(
        bool exigirEmailConfirmado = false)
    {
        var contador = new PasswordHasherContador();
        var factory = new CustomWebApplicationFactory(
            contadorHash: contador,
            exigirEmailConfirmado: exigirEmailConfirmado);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();
        // Zera depois da subida (geração do hash fictício) e da
        // criação da conta de teste.
        contador.Zerar();
        return (factory, client, contador);
    }

    private static Task<HttpResponseMessage> LoginAsync(
        HttpClient client, string email, string senha)
    {
        return client.PostAsJsonAsync(
            "/api/auth/login", new { email, senha });
    }

    [Fact]
    public async Task EmailInexistente_UmaVerificacaoFicticia_401()
    {
        var (factory, client, contador) = await CriarAsync();
        await using var _ = factory;
        using var __ = client;

        using var resposta = await LoginAsync(
            client, "ninguem@cadernoatlas.local", "qualquer");

        Assert.Equal(HttpStatusCode.Unauthorized, resposta.StatusCode);
        Assert.False(resposta.Headers.Contains("Set-Cookie"));
        Assert.Equal(1, contador.Verificacoes);
        Assert.Equal(0, contador.Hashes);
    }

    [Fact]
    public async Task SenhaIncorreta_UmaVerificacaoReal_401()
    {
        var (factory, client, contador) = await CriarAsync();
        await using var _ = factory;
        using var __ = client;

        using var resposta = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            "senha-errada");

        Assert.Equal(HttpStatusCode.Unauthorized, resposta.StatusCode);
        Assert.Equal(1, contador.Verificacoes);
    }

    [Fact]
    public async Task LoginValido_UmaVerificacaoReal_200()
    {
        var (factory, client, contador) = await CriarAsync();
        await using var _ = factory;
        using var __ = client;

        using var resposta = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            CustomWebApplicationFactory.SenhaTeste);

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        Assert.True(resposta.Headers.Contains("Set-Cookie"));
        Assert.Equal(1, contador.Verificacoes);
    }

    [Fact]
    public async Task ContaJaBloqueada_UmaVerificacaoFicticia_401()
    {
        var (factory, client, contador) = await CriarAsync();
        await using var _ = factory;
        using var __ = client;

        using (var scope = factory.Services.CreateScope())
        {
            var userManager = scope.ServiceProvider
                .GetRequiredService<UserManager<Usuario>>();
            var usuario = (await userManager.FindByEmailAsync(
                CustomWebApplicationFactory.EmailTeste))!;
            var bloqueio = await userManager.SetLockoutEndDateAsync(
                usuario, DateTimeOffset.UtcNow.AddMinutes(5));
            Assert.True(bloqueio.Succeeded);
        }

        contador.Zerar();
        using var resposta = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            CustomWebApplicationFactory.SenhaTeste);

        Assert.Equal(HttpStatusCode.Unauthorized, resposta.StatusCode);
        Assert.False(resposta.Headers.Contains("Set-Cookie"));
        Assert.Equal(1, contador.Verificacoes);
    }

    [Fact]
    public async Task ContaSemHash_UmaVerificacaoFicticia_401()
    {
        var (factory, client, contador) = await CriarAsync();
        await using var _ = factory;
        using var __ = client;

        using (var scope = factory.Services.CreateScope())
        {
            var userManager = scope.ServiceProvider
                .GetRequiredService<UserManager<Usuario>>();
            var resultado = await userManager.CreateAsync(new Usuario
            {
                UserName = "sem-hash@cadernoatlas.local",
                Email = "sem-hash@cadernoatlas.local",
                EmailConfirmed = true,
                Nome = "Sem hash"
            });
            Assert.True(resultado.Succeeded);
        }

        contador.Zerar();
        using var resposta = await LoginAsync(
            client, "sem-hash@cadernoatlas.local", "qualquer");

        Assert.Equal(HttpStatusCode.Unauthorized, resposta.StatusCode);
        Assert.Equal(1, contador.Verificacoes);
    }

    [Fact]
    public async Task QuintaFalhaAtingeLockout_SemVerificacaoDuplicada()
    {
        var (factory, client, contador) = await CriarAsync();
        await using var _ = factory;
        using var __ = client;

        for (var i = 0; i < 4; i++)
        {
            contador.Zerar();
            using var falha = await LoginAsync(
                client,
                CustomWebApplicationFactory.EmailTeste,
                "senha-errada");
            Assert.Equal(HttpStatusCode.Unauthorized, falha.StatusCode);
            Assert.Equal(1, contador.Verificacoes);
        }

        // Quinta falha: a verificação real acontece e provoca o
        // bloqueio; nenhuma fictícia adicional.
        contador.Zerar();
        using var quinta = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            "senha-errada");
        Assert.Equal(HttpStatusCode.Unauthorized, quinta.StatusCode);
        Assert.Equal(1, contador.Verificacoes);

        // Nova tentativa durante o lockout, mesmo com a senha
        // correta: uma fictícia, 401, sem cookie.
        contador.Zerar();
        using var durante = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            CustomWebApplicationFactory.SenhaTeste);
        Assert.Equal(HttpStatusCode.Unauthorized, durante.StatusCode);
        Assert.False(durante.Headers.Contains("Set-Cookie"));
        Assert.Equal(1, contador.Verificacoes);
    }

    [Fact]
    public async Task ContaNaoPermitida_UmaVerificacaoFicticia_401()
    {
        var (factory, client, contador) =
            await CriarAsync(exigirEmailConfirmado: true);
        await using var _ = factory;
        using var __ = client;

        using (var scope = factory.Services.CreateScope())
        {
            var userManager = scope.ServiceProvider
                .GetRequiredService<UserManager<Usuario>>();
            var resultado = await userManager.CreateAsync(
                new Usuario
                {
                    UserName = "nao-confirmado@cadernoatlas.local",
                    Email = "nao-confirmado@cadernoatlas.local",
                    EmailConfirmed = false,
                    Nome = "Não confirmado"
                },
                "Senha-Nao-Confirmado-123!");
            Assert.True(resultado.Succeeded);
        }

        contador.Zerar();
        using var resposta = await LoginAsync(
            client,
            "nao-confirmado@cadernoatlas.local",
            "Senha-Nao-Confirmado-123!");

        Assert.Equal(HttpStatusCode.Unauthorized, resposta.StatusCode);
        Assert.Equal(1, contador.Verificacoes);
    }

    [Fact]
    public async Task HashFicticio_GeradoNaSubida_VerificacaoFalha()
    {
        var (factory, client, contador) = await CriarAsync();
        await using var _ = factory;
        using var __ = client;

        var hashFicticio = factory.Services
            .GetRequiredService<HashFicticioLogin>();
        Assert.False(string.IsNullOrWhiteSpace(hashFicticio.Hash));

        using var scope = factory.Services.CreateScope();
        var hasher = scope.ServiceProvider
            .GetRequiredService<IPasswordHasher<Usuario>>();
        contador.Zerar();
        var resultado = hasher.VerifyHashedPassword(
            new Usuario(), hashFicticio.Hash, "qualquer-senha");
        Assert.Equal(PasswordVerificationResult.Failed, resultado);
        Assert.Equal(1, contador.Verificacoes);
        Assert.Equal(0, contador.Hashes);
    }
}
