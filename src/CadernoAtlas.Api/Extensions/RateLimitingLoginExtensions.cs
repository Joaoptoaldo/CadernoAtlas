using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CadernoAtlas.Api.Extensions;

/// <summary>
/// Rate limiting por IP no login e forwarded headers opt-in.
/// Recurso nativo do ASP.NET Core, sem pacote novo; contadores
/// em memória por instância (limitação documentada).
/// </summary>
public static class RateLimitingLoginExtensions
{
    public const string PoliticaLogin = "login";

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

    public static IServiceCollection AdicionarRateLimitingLogin(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var permitLimit = configuration.GetValue<int?>(
            "RateLimiting:Login:PermitLimit");
        var windowMinutes = configuration.GetValue<int?>(
            "RateLimiting:Login:WindowMinutes");
        var segments = configuration.GetValue<int?>(
            "RateLimiting:Login:SegmentsPerWindow");

        if (permitLimit is null or <= 0
            || windowMinutes is null or <= 0
            || segments is null or <= 0
            || segments > windowMinutes)
        {
            throw new InvalidOperationException(
                "Configuração inválida de RateLimiting:Login: " +
                "PermitLimit, WindowMinutes e SegmentsPerWindow " +
                "são obrigatórios e positivos, com segmentos " +
                "no máximo iguais à janela em minutos.");
        }

        var janela = TimeSpan.FromMinutes(windowMinutes.Value);

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode =
                StatusCodes.Status429TooManyRequests;

            options.AddPolicy(PoliticaLogin, context =>
                RateLimitPartition.GetSlidingWindowLimiter(
                    ChaveParticao(context.Connection.RemoteIpAddress),
                    _ => new SlidingWindowRateLimiterOptions
                    {
                        PermitLimit = permitLimit.Value,
                        Window = janela,
                        SegmentsPerWindow = segments.Value,
                        QueueLimit = 0,
                        AutoReplenishment = true
                    }));

            options.OnRejected = async (context, cancellationToken) =>
            {
                var httpContext = context.HttpContext;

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
                // Sem e-mail nem senha: o corpo nem é lido.
                logger.LogWarning(
                    "Login rejeitado por rate limiting da " +
                    "partição {Particao}; Retry-After {Segundos}s.",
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
                    Title = "Muitas tentativas de login.",
                    Detail = "Aguarde alguns minutos e tente novamente.",
                    Status = StatusCodes.Status429TooManyRequests
                };

                await httpContext.Response.WriteAsync(
                    JsonSerializer.Serialize(problema),
                    cancellationToken);
            };
        });

        return services;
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
