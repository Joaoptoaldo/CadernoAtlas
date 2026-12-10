using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;

namespace CadernoAtlas.Api.Services.ConcursosExternos;

public sealed class VagalixConcursoProvider : IConcursoProvider
{
    private const string CaminhoCatalogo = "dados/concursos-abertos.json";

    public string CodigoFonte => "vagalix";

    private static readonly JsonSerializerOptions JsonOptions =
        new(JsonSerializerDefaults.Web)
        {
            PropertyNameCaseInsensitive = true
        };

    private readonly HttpClient _httpClient;
    private readonly VagalixOptions _options;

    public VagalixConcursoProvider(
        HttpClient httpClient,
        IOptions<VagalixOptions> options)
    {
        _httpClient = httpClient;
        _options = options.Value;
    }

    public async Task<CatalogoConcursosExternos> ObterConcursosAbertosAsync(
        CancellationToken cancellationToken)
    {
        if (!_options.Enabled)
        {
            throw new ConcursoProviderException(
                "A integração externa de concursos está desabilitada.");
        }

        VagalixCatalogoDto? catalogo;

        try
        {
            catalogo = await _httpClient.GetFromJsonAsync<VagalixCatalogoDto>(
                CaminhoCatalogo,
                JsonOptions,
                cancellationToken);
        }
        catch (HttpRequestException exception)
        {
            throw new ConcursoProviderException(
                "Não foi possível consultar a fonte externa de concursos.",
                exception);
        }
        catch (OperationCanceledException exception)
            when (!cancellationToken.IsCancellationRequested)
        {
            throw new ConcursoProviderException(
                "A consulta à fonte externa de concursos excedeu o tempo limite.",
                exception);
        }
        catch (JsonException exception)
        {
            throw new ConcursoProviderException(
                "A fonte externa retornou um catálogo em formato inválido.",
                exception);
        }

        if (catalogo?.Concursos is null)
        {
            throw new ConcursoProviderException(
                "A fonte externa retornou um catálogo sem a lista de concursos.");
        }

        try
        {
            var concursos = catalogo.Concursos
                .Select(MapearConcurso)
                .ToArray();

            var metadados = new MetadadosCatalogoConcursos(
                TextoObrigatorio(catalogo.Fonte, "fonte"),
                ConverterUrl(catalogo.Url),
                TextoObrigatorio(catalogo.Licenca, "licenca"),
                ConverterUrl(catalogo.LicencaUrl),
                TextoObrigatorio(catalogo.Atribuicao, "atribuicao"),
                ConverterData(catalogo.DataReferencia, "data_referencia"),
                catalogo.AtualizadoEm,
                catalogo.Total);

            return new CatalogoConcursosExternos(
                metadados,
                concursos);
        }
        catch (JsonException exception)
        {
            throw new ConcursoProviderException(
                "O catálogo externo contém dados incompatíveis com o formato esperado.",
                exception);
        }
    }

    private static ConcursoDescoberto MapearConcurso(
        VagalixConcursoDto origem)
    {
        var identificador = TextoObrigatorio(origem.Slug, "slug");
        var orgao = TextoObrigatorio(origem.Orgao, "orgao");

        return new ConcursoDescoberto(
            identificador,
            orgao,
            NormalizarOpcional(origem.Esfera),
            NormalizarUf(origem.Uf),
            NormalizarOpcional(origem.Cidade),
            NormalizarOpcional(origem.Banca),
            origem.Vagas,
            origem.CadastroReserva,
            origem.SalarioMin,
            origem.SalarioMax,
            origem.TaxaMin,
            origem.TaxaMax,
            ConverterNiveis(origem.Niveis),
            ConverterData(origem.InscricaoInicio, "inscricao_inicio"),
            ConverterData(origem.InscricaoFim, "inscricao_fim"),
            ConverterData(origem.Prova, "prova"),
            ConverterUrl(origem.Url),
            ConverterUrl(origem.EditalUrl),
            ConverterData(origem.ConferidoEm, "conferido_em"));
    }

    private static IReadOnlyList<string> ConverterNiveis(string? niveis)
    {
        if (string.IsNullOrWhiteSpace(niveis))
        {
            return Array.Empty<string>();
        }

        return niveis
            .Split(',', StringSplitOptions.RemoveEmptyEntries |
                         StringSplitOptions.TrimEntries)
            .Select(nivel => nivel.ToLowerInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    private static DateOnly? ConverterData(
        string? valor,
        string nomeCampo)
    {
        if (string.IsNullOrWhiteSpace(valor))
        {
            return null;
        }

        if (DateOnly.TryParseExact(
                valor,
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var data))
        {
            return data;
        }

        throw new JsonException(
            $"O campo '{nomeCampo}' não contém uma data válida no formato AAAA-MM-DD.");
    }

    private static Uri? ConverterUrl(string? valor)
    {
        if (!Uri.TryCreate(valor, UriKind.Absolute, out var uri))
        {
            return null;
        }

        return uri.Scheme == Uri.UriSchemeHttp ||
               uri.Scheme == Uri.UriSchemeHttps
            ? uri
            : null;
    }

    private static string TextoObrigatorio(
        string? valor,
        string nomeCampo)
    {
        if (string.IsNullOrWhiteSpace(valor))
        {
            throw new JsonException(
                $"O campo obrigatório '{nomeCampo}' não foi informado.");
        }

        return valor.Trim();
    }

    private static string? NormalizarOpcional(string? valor)
    {
        return string.IsNullOrWhiteSpace(valor)
            ? null
            : valor.Trim();
    }

    private static string? NormalizarUf(string? uf)
    {
        return string.IsNullOrWhiteSpace(uf)
            ? null
            : uf.Trim().ToUpperInvariant();
    }

    private sealed class VagalixCatalogoDto
    {
        public VagalixCatalogoDto()
        {
        }

        [JsonPropertyName("fonte")]
        public string? Fonte { get; init; }

        [JsonPropertyName("url")]
        public string? Url { get; init; }

        [JsonPropertyName("licenca")]
        public string? Licenca { get; init; }

        [JsonPropertyName("licenca_url")]
        public string? LicencaUrl { get; init; }

        [JsonPropertyName("atribuicao")]
        public string? Atribuicao { get; init; }

        [JsonPropertyName("data_referencia")]
        public string? DataReferencia { get; init; }

        [JsonPropertyName("atualizado_em")]
        public DateTimeOffset? AtualizadoEm { get; init; }

        [JsonPropertyName("total")]
        public int Total { get; init; }

        [JsonPropertyName("concursos")]
        public List<VagalixConcursoDto>? Concursos { get; init; }
    }

    private sealed class VagalixConcursoDto
    {
        public VagalixConcursoDto()
        {
        }

        [JsonPropertyName("slug")]
        public string? Slug { get; init; }

        [JsonPropertyName("url")]
        public string? Url { get; init; }

        [JsonPropertyName("orgao")]
        public string? Orgao { get; init; }

        [JsonPropertyName("esfera")]
        public string? Esfera { get; init; }

        [JsonPropertyName("uf")]
        public string? Uf { get; init; }

        [JsonPropertyName("cidade")]
        public string? Cidade { get; init; }

        [JsonPropertyName("banca")]
        public string? Banca { get; init; }

        [JsonPropertyName("vagas")]
        public int? Vagas { get; init; }

        [JsonPropertyName("cadastro_reserva")]
        public bool CadastroReserva { get; init; }

        [JsonPropertyName("salario_min")]
        public decimal? SalarioMin { get; init; }

        [JsonPropertyName("salario_max")]
        public decimal? SalarioMax { get; init; }

        [JsonPropertyName("taxa_min")]
        public decimal? TaxaMin { get; init; }

        [JsonPropertyName("taxa_max")]
        public decimal? TaxaMax { get; init; }

        [JsonPropertyName("niveis")]
        public string? Niveis { get; init; }

        [JsonPropertyName("inscricao_inicio")]
        public string? InscricaoInicio { get; init; }

        [JsonPropertyName("inscricao_fim")]
        public string? InscricaoFim { get; init; }

        [JsonPropertyName("prova")]
        public string? Prova { get; init; }

        [JsonPropertyName("edital_url")]
        public string? EditalUrl { get; init; }

        [JsonPropertyName("conferido_em")]
        public string? ConferidoEm { get; init; }
    }
}
