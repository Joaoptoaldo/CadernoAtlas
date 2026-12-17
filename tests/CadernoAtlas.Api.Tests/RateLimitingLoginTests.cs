using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Extensions;
using Microsoft.Data.Sqlite;

namespace CadernoAtlas.Api.Tests;

// Rate limiting por IP no login: cota, 429, partições,
// spoofing, lockout e configuração. Sem PostgreSQL: o
// limitador é em memória.
public sealed class RateLimitingLoginTests
{
    private static async Task<HttpResponseMessage> LoginAsync(
        HttpClient client,
        string email,
        string senha,
        string? forwardedFor = null)
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new { email, senha })
        };
        if (forwardedFor is not null)
        {
            request.Headers.TryAddWithoutValidation(
                "X-Forwarded-For", forwardedFor);
        }

        return await client.SendAsync(request);
    }

    [Fact]
    public async Task EstourarCota_429ProblemDetailsComRetryAfter()
    {
        await using var factory =
            new CustomWebApplicationFactory(limiteLogin: 3);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();

        for (var i = 0; i < 3; i++)
        {
            using var dentro = await LoginAsync(
                client, "ninguem@cadernoatlas.local", "x");
            Assert.Equal(HttpStatusCode.Unauthorized, dentro.StatusCode);
        }

        using var rejeitado = await LoginAsync(
            client, "ninguem@cadernoatlas.local", "x");

        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitado.StatusCode);
        Assert.Equal(
            "application/problem+json",
            rejeitado.Content.Headers.ContentType?.MediaType);
        Assert.True(rejeitado.Headers.TryGetValues(
            "Retry-After", out var retryAfter));
        var segundos = int.Parse(retryAfter.Single());
        Assert.InRange(segundos, 1, 300);

        var corpo = await rejeitado.Content
            .ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            "Muitas tentativas de login.",
            corpo.GetProperty("title").GetString());
        Assert.Equal(429, corpo.GetProperty("status").GetInt32());
    }

    [Fact]
    public async Task ValoresDeProducao_DezPassamDecimaPrimeira429()
    {
        // limiteLogin null: vale o appsettings (10/5 min).
        await using var factory =
            new CustomWebApplicationFactory(limiteLogin: null);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();

        for (var i = 0; i < 10; i++)
        {
            using var dentro = await LoginAsync(
                client, "ninguem@cadernoatlas.local", "x");
            Assert.Equal(HttpStatusCode.Unauthorized, dentro.StatusCode);
        }

        using var rejeitado = await LoginAsync(
            client, "ninguem@cadernoatlas.local", "x");
        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitado.StatusCode);
    }

    [Fact]
    public async Task AbaixoDaCota_LoginValidoEFalhaUniforme()
    {
        await using var factory =
            new CustomWebApplicationFactory(limiteLogin: 3);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();

        using var falha = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            "senha-errada");
        Assert.Equal(HttpStatusCode.Unauthorized, falha.StatusCode);

        using var valido = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            CustomWebApplicationFactory.SenhaTeste);
        Assert.Equal(HttpStatusCode.OK, valido.StatusCode);
        Assert.True(valido.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task ParticoesIndependentes_IpEstouradoNaoBloqueiaOutro()
    {
        // Proxy de teste declarado confiável: o peer do
        // TestServer é loopback/sem IP, declarado aqui só
        // neste host para o X-Forwarded-For ser aceito.
        await using var factory = new CustomWebApplicationFactory(
            limiteLogin: 2,
            forwardedHeaders: true,
            proxyConhecido: "127.0.0.1");
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();

        for (var i = 0; i < 2; i++)
        {
            using var dentro = await LoginAsync(
                client, "ninguem@cadernoatlas.local", "x",
                forwardedFor: "203.0.113.10");
            Assert.Equal(HttpStatusCode.Unauthorized, dentro.StatusCode);
        }

        using var estourado = await LoginAsync(
            client, "ninguem@cadernoatlas.local", "x",
            forwardedFor: "203.0.113.10");
        Assert.Equal(
            HttpStatusCode.TooManyRequests, estourado.StatusCode);

        using var outroIp = await LoginAsync(
            client,
            CustomWebApplicationFactory.EmailTeste,
            CustomWebApplicationFactory.SenhaTeste,
            forwardedFor: "203.0.113.20");
        Assert.Equal(HttpStatusCode.OK, outroIp.StatusCode);
    }

    [Fact]
    public async Task SpoofingIgnorado_RotacionarForwardedForNaoEscapa()
    {
        // Forwarded headers desligados (padrão): o header é
        // ignorado e a partição continua a mesma.
        await using var factory =
            new CustomWebApplicationFactory(limiteLogin: 2);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();

        for (var i = 0; i < 2; i++)
        {
            using var dentro = await LoginAsync(
                client, "ninguem@cadernoatlas.local", "x",
                forwardedFor: $"203.0.113.{10 + i}");
            Assert.Equal(HttpStatusCode.Unauthorized, dentro.StatusCode);
        }

        using var rejeitado = await LoginAsync(
            client, "ninguem@cadernoatlas.local", "x",
            forwardedFor: "203.0.113.99");
        Assert.Equal(
            HttpStatusCode.TooManyRequests, rejeitado.StatusCode);
    }

    [Fact]
    public async Task Rejeitado429_NaoAutenticaNemAlimentaLockout()
    {
        // Limite 3: duas falhas reais (abaixo do lockout de 5),
        // terceira permissão consumida, tentativa válida
        // rejeitada com 429; em host novo sobre o mesmo banco,
        // a senha correta autentica — o 429 não contou falha.
        var caminho = Path.Combine(
            Path.GetTempPath(),
            $"cadernoatlas-rl-{Guid.NewGuid():N}.db");
        try
        {
            await using (var factory = new CustomWebApplicationFactory(
                limiteLogin: 3, caminhoBanco: caminho))
            {
                await factory.InicializarBancoAsync();
                var client = factory.CriarClienteAnonimo();

                for (var i = 0; i < 2; i++)
                {
                    using var falha = await LoginAsync(
                        client,
                        CustomWebApplicationFactory.EmailTeste,
                        "senha-errada");
                    Assert.Equal(
                        HttpStatusCode.Unauthorized, falha.StatusCode);
                }

                using var terceira = await LoginAsync(
                    client, "ninguem@cadernoatlas.local", "x");
                Assert.Equal(
                    HttpStatusCode.Unauthorized, terceira.StatusCode);

                using var rejeitado = await LoginAsync(
                    client,
                    CustomWebApplicationFactory.EmailTeste,
                    CustomWebApplicationFactory.SenhaTeste);
                Assert.Equal(
                    HttpStatusCode.TooManyRequests,
                    rejeitado.StatusCode);
                Assert.False(
                    rejeitado.Headers.Contains("Set-Cookie"));
            }

            // Escopo em bloco: a segunda factory é descartada
            // antes do finally apagar o banco temporário.
            await using (var factoryNova =
                new CustomWebApplicationFactory(
                    limiteLogin: 3, caminhoBanco: caminho))
            {
                await factoryNova.InicializarBancoAsync();
                var clientNovo = factoryNova.CriarClienteAnonimo();

                using var valido = await LoginAsync(
                    clientNovo,
                    CustomWebApplicationFactory.EmailTeste,
                    CustomWebApplicationFactory.SenhaTeste);
                Assert.Equal(HttpStatusCode.OK, valido.StatusCode);
            }
        }
        finally
        {
            await ApagarBancoTemporarioAsync(caminho);
        }
    }

    // Limpeza do banco temporário: no Windows, o pool do
    // SQLite pode manter o arquivo aberto mesmo após o
    // descarte dos hosts. Limpa os pools e tenta de novo
    // por alguns instantes; se ainda assim não apagar,
    // deixa o arquivo temporário para o sistema recolher
    // em vez de falhar o teste na limpeza.
    private static async Task ApagarBancoTemporarioAsync(
        string caminho)
    {
        SqliteConnection.ClearAllPools();

        string[] arquivos =
            [caminho, caminho + "-wal", caminho + "-shm",
                caminho + "-journal"];

        for (var tentativa = 0; tentativa < 10; tentativa++)
        {
            try
            {
                foreach (var arquivo in arquivos)
                {
                    File.Delete(arquivo);
                }

                return;
            }
            catch (Exception ex) when (
                ex is IOException or UnauthorizedAccessException)
            {
                await Task.Delay(100);
            }
        }
    }

    [Fact]
    public async Task SoLoginLimitado_OutrasRotasSem429()
    {
        await using var factory =
            new CustomWebApplicationFactory(limiteLogin: 2);
        await factory.InicializarBancoAsync();
        var client = factory.CriarClienteAnonimo();

        for (var i = 0; i < 5; i++)
        {
            using var health = await client.GetAsync("/health/live");
            Assert.Equal(HttpStatusCode.OK, health.StatusCode);

            using var me = await client.GetAsync("/api/auth/me");
            Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);
        }

        using var register = await client.PostAsync(
            "/register", JsonContent.Create(new { }));
        Assert.Equal(HttpStatusCode.NotFound, register.StatusCode);
    }

    [Fact]
    public void ConfiguracaoInvalida_DerrubaSubida()
    {
        using (var factory = new CustomWebApplicationFactory(
            limiteLogin: 0))
        {
            Assert.ThrowsAny<Exception>(() => factory.CreateClient());
        }

        using (var factory = new CustomWebApplicationFactory(
            forwardedHeaders: true, proxyConhecido: null))
        {
            Assert.ThrowsAny<Exception>(() => factory.CreateClient());
        }
    }

    [Theory]
    [InlineData("2001:db8:abcd:1234:5678:9abc:def0:1234",
        "2001:db8:abcd:1234::/64")]
    [InlineData("::ffff:203.0.113.10", "203.0.113.10")]
    [InlineData("203.0.113.10", "203.0.113.10")]
    public void ChaveParticao_NormalizaEndereco(
        string endereco, string esperado)
    {
        Assert.Equal(
            esperado,
            RateLimitingLoginExtensions.ChaveParticao(
                IPAddress.Parse(endereco)));
    }

    [Fact]
    public void ChaveParticao_SemIp_ParticaoUnica()
    {
        Assert.Equal(
            "sem-ip",
            RateLimitingLoginExtensions.ChaveParticao(null));
    }
}
