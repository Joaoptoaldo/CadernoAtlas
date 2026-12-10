using Microsoft.Extensions.Options;

namespace CadernoAtlas.Api.Services.ConcursosExternos;

public static class ConcursosExternosServiceCollectionExtensions
{
    public static IServiceCollection AddConcursosExternos(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        services.AddOptions<VagalixOptions>()
            .Bind(configuration.GetSection(VagalixOptions.SectionName))
            .Validate(
                options =>
                    Uri.TryCreate(
                        options.BaseAddress,
                        UriKind.Absolute,
                        out var uri) &&
                    (uri.Scheme == Uri.UriSchemeHttp ||
                     uri.Scheme == Uri.UriSchemeHttps),
                "A URL base do Vagalix deve ser uma URL HTTP ou HTTPS válida.")
            .Validate(
                options => options.TimeoutSeconds is > 0 and <= 120,
                "TimeoutSeconds deve estar entre 1 e 120 segundos.")
            .ValidateOnStart();

        services.AddHttpClient<IConcursoProvider, VagalixConcursoProvider>(
            (serviceProvider, httpClient) =>
            {
                var options = serviceProvider
                    .GetRequiredService<IOptions<VagalixOptions>>()
                    .Value;

                httpClient.BaseAddress = new Uri(
                    options.BaseAddress,
                    UriKind.Absolute);

                httpClient.Timeout = TimeSpan.FromSeconds(
                    options.TimeoutSeconds);
            });

        return services;
    }
}
