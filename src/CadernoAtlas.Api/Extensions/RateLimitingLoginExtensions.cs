using System.Net;
using System.Net.Sockets;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CadernoAtlas.Api.Extensions;

/// <summary>
/// Rate limiting do login (por IP) e da troca da própria
/// senha (por usuário autenticado e IP), além dos forwarded
/// headers opt-in. Recurso nativo do ASP.NET Core, sem pacote
/// novo; contadores em memória por instância (limitação
/// documentada).
/// </summary>
public static class RateLimitingLoginExtensions
{
    public const string PoliticaLogin = "login";
    public const string PoliticaTrocarSenha = "trocar-senha";

    /// <summary>
    /// Chave de partição: IP de origem normalizado. 
    /// IPv4-mapped é desembrulhado e IPv6 é reduzido ao prefixo /64, 
    /// para que rotacionar o sufixo não gere partição nova. 
    /// Sem IP (TestServer), partição única explícita, nunca sem limite.
    /// </summary>
    /// <param name="endereco">Endereço IP de origem</param>
    /// <returns>Representação da chave de partição</returns>
    public static string ChaveParticao(IPAddress? endereco)
    {
        if (endereco is null)
        {
            return "sem-ip";
        }

        if (endereco.IsIPv4MappedToIPv6)
        {
            endereco = endereco.MapToIPv4();
        }

        if (endereco.AddressFamily == AddressFamily.InterNetworkV6)
        {
            var bytes = endereco.GetAddressBytes();
            Array.Clear(bytes, 8, 8);
            return new IPAddress(bytes) + "/64";
        }

        return endereco.ToString();
    }

    /// <summary>
    /// Chave da troca de senha: usuário das claims combinado ao IP normalizado. 
    /// Assim, outro usuário no mesmo IP e o mesmo usuário em outro IP têm cotas independentes.
    /// Requisição sem identidade válida usa partição anônima própria
    /// e não consome a cota de uma conta.
    /// </summary>
    /// <param name="usuario">Usuário autenticado</param>
    /// <param name="endereco">Endereço IP de origem</param>
    /// <returns>Representação da chave de partição</returns>
    public static string ChaveParticaoTrocarSenha(
        ClaimsPrincipal? usuario,
        IPAddress? endereco)
    {
        var ip = ChaveParticao(endereco);
        var valor = usuario?.Identity?.IsAuthenticated == true
            ? usuario.FindFirstValue(ClaimTypes.NameIdentifier)
            : null;

        if (Guid.TryParse(valor, out var usuarioId)
            && usuarioId != Guid.Empty)
        {
            return $"{usuarioId:N}|{ip}";
        }

        return usuario?.Identity?.IsAuthenticated == true
            ? $"autenticado-sem-id|{ip}"
            : $"anonimo|{ip}";
    }

    public static IServiceCollection AdicionarRateLimitingLogin(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var login = LerConfiguracao(configuration, "Login");
        var trocarSenha = LerConfiguracao(
            configuration, "TrocarSenha");

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode =
                StatusCodes.Status429TooManyRequests;

            options.AddPolicy(PoliticaLogin, context =>
                RateLimitPartition.GetSlidingWindowLimiter(
                    ChaveParticao(context.Connection.RemoteIpAddress),
                    _ => CriarOpcoes(login)));

            // A autenticação roda antes do limitador para as
            // claims estarem disponíveis nesta partição. A
            // autorização e o controller continuam depois:
            // nenhuma verificação de senha acontece antes da
            // cota, e rejeitar aqui não alimenta o lockout do
            // Identity nem bloqueia a conta.
            options.AddPolicy(PoliticaTrocarSenha, context =>
                RateLimitPartition.GetSlidingWindowLimiter(
                    ChaveParticaoTrocarSenha(
                        context.User,
                        context.Connection.RemoteIpAddress),
                    _ => CriarOpcoes(trocarSenha)));

            options.OnRejected = async (context, cancellationToken) =>
            {
                var httpContext = context.HttpContext;
                var politica = httpContext.GetEndpoint()?
                    .Metadata
                    .GetMetadata<EnableRateLimitingAttribute>()?
                    .PolicyName;
                var trocaSenha = politica == PoliticaTrocarSenha;
                var janela = trocaSenha
                    ? trocarSenha.Janela
                    : login.Janela;

                var retryAfter = janela;
                if (context.Lease.TryGetMetadata(
                        MetadataName.RetryAfter, out var metadado)
                    && metadado > TimeSpan.Zero)
                {
                    retryAfter = metadado;
                }

                var segundos = (int)Math.Ceiling(
                    retryAfter.TotalSeconds);

                var logger = httpContext.RequestServices
                    .GetRequiredService<ILoggerFactory>()
                    .CreateLogger("RateLimitingLogin");
                // Sem e-mail, senha nem identificador do usuário:
                // o corpo nem é lido e a partição da troca não é
                // registrada.
                logger.LogWarning(
                    "{Operacao} rejeitada por rate limiting do " +
                    "IP {ParticaoIp}; Retry-After {Segundos}s.",
                    trocaSenha ? "Troca de senha" : "Login",
                    ChaveParticao(
                        httpContext.Connection.RemoteIpAddress),
                    segundos);

                httpContext.Response.StatusCode =
                    StatusCodes.Status429TooManyRequests;
                httpContext.Response.ContentType =
                    "application/problem+json";
                httpContext.Response.Headers.RetryAfter =
                    segundos.ToString(
                        System.Globalization.CultureInfo
                            .InvariantCulture);

                var problema = new ProblemDetails
                {
                    Title = trocaSenha
                        ? "Muitas tentativas de troca de senha."
                        : "Muitas tentativas de login.",
                    Detail =
                        "Aguarde alguns minutos e tente novamente.",
                    Status = StatusCodes.Status429TooManyRequests
                };

                await httpContext.Response.WriteAsync(
                    JsonSerializer.Serialize(problema),
                    cancellationToken);
            };
        });

        return services;
    }

    private sealed record ConfiguracaoRateLimiting(
        int PermitLimit,
        TimeSpan Janela,
        int SegmentsPerWindow);

    private static ConfiguracaoRateLimiting LerConfiguracao(
        IConfiguration configuration,
        string politica)
    {
        var permitLimit = configuration.GetValue<int?>(
            $"RateLimiting:{politica}:PermitLimit");
        var windowMinutes = configuration.GetValue<int?>(
            $"RateLimiting:{politica}:WindowMinutes");
        var segments = configuration.GetValue<int?>(
            $"RateLimiting:{politica}:SegmentsPerWindow");

        if (permitLimit is null or <= 0
            || windowMinutes is null or <= 0
            || segments is null or <= 0
            || segments > windowMinutes)
        {
            throw new InvalidOperationException(
                $"Configuração inválida de RateLimiting:{politica}: " +
                "PermitLimit, WindowMinutes e SegmentsPerWindow " +
                "são obrigatórios e positivos, com segmentos " +
                "no máximo iguais à janela em minutos.");
        }

        return new ConfiguracaoRateLimiting(
            permitLimit.Value,
            TimeSpan.FromMinutes(windowMinutes.Value),
            segments.Value);
    }

    private static SlidingWindowRateLimiterOptions CriarOpcoes(
        ConfiguracaoRateLimiting configuracao)
    {
        return new SlidingWindowRateLimiterOptions
        {
            PermitLimit = configuracao.PermitLimit,
            Window = configuracao.Janela,
            SegmentsPerWindow = configuracao.SegmentsPerWindow,
            QueueLimit = 0,
            AutoReplenishment = true
        };
    }

    /// <summary>
    /// Forwarded headers desligados por padrão: a partição usa o IP da conexão TCP, que o cliente não forja. 
    /// Ligar exige declarar os proxies/redes confiáveis do ambiente; ligado
    /// sem declaração, a API não sobe. Nunca confiar em qualquer origem.
    /// </summary>
    /// <param name="configuration">Configuração da aplicação</param>
    /// <returns>Resultado da verificação</returns>
    public static bool ForwardedHeadersHabilitado(
        IConfiguration configuration)
    {
        return configuration.GetValue<bool>(
            "Proxy:ForwardedHeadersEnabled");
    }

    public static IServiceCollection ConfigurarForwardedHeaders(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        if (!ForwardedHeadersHabilitado(configuration))
        {
            return services;
        }

        var proxies = configuration
            .GetSection("Proxy:KnownProxies")
            .Get<string[]>() ?? [];
        var redes = configuration
            .GetSection("Proxy:KnownNetworks")
            .Get<string[]>() ?? [];

        if (proxies.Length == 0 && redes.Length == 0)
        {
            throw new InvalidOperationException(
                "Proxy:ForwardedHeadersEnabled está ligado sem " +
                "nenhum Proxy:KnownProxies/KnownNetworks " +
                "declarado. Declare o proxy real do ambiente " +
                "ou desligue os forwarded headers.");
        }

        services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders =
                ForwardedHeaders.XForwardedFor
                | ForwardedHeaders.XForwardedProto;
            options.ForwardLimit = 1;

            // Só o declarado na configuração é confiável,
            // inclusive loopback.
            options.KnownProxies.Clear();
            options.KnownIPNetworks.Clear();

            foreach (var proxy in proxies)
            {
                if (!IPAddress.TryParse(proxy, out var endereco))
                {
                    throw new InvalidOperationException(
                        $"Proxy conhecido inválido: '{proxy}'.");
                }

                options.KnownProxies.Add(endereco);
            }

            foreach (var rede in redes)
            {
                if (!System.Net.IPNetwork.TryParse(rede, out var ipNetwork))
                {
                    throw new InvalidOperationException(
                        $"Rede conhecida inválida: '{rede}'.");
                }

                options.KnownIPNetworks.Add(ipNetwork);
            }
        });

        return services;
    }
}
