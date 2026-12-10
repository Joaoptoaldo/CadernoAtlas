using System.Net;
using System.Text;
using CadernoAtlas.Api.Services.ConcursosExternos;
using Microsoft.Extensions.Options;

namespace CadernoAtlas.Api.Tests.ConcursosExternos;

public sealed class VagalixConcursoProviderTests
{
    [Fact]
    public async Task ObterConcursosAbertosAsync_JsonValido_MapeiaCatalogoENormalizaNiveis()
    {
        const string json = """
            {
              "fonte": "Vagalix",
              "url": "https://www.vagalix.com.br/dados/",
              "licenca": "CC BY 4.0",
              "licenca_url": "https://creativecommons.org/licenses/by/4.0/",
              "atribuicao": "Fonte: Vagalix, dados abertos sob licença CC BY 4.0",
              "data_referencia": "2026-12-10",
              "atualizado_em": "2026-12-10T07:58:45-03:00",
              "total": 1,
              "concursos": [
                {
                  "slug": "prefeitura-municipal-arvoredo-sc-2026",
                  "url": "https://www.vagalix.com.br/concurso/prefeitura-municipal-arvoredo-sc-2026/",
                  "orgao": "Prefeitura Municipal de Arvoredo",
                  "esfera": "municipal",
                  "uf": "sc",
                  "cidade": "Arvoredo",
                  "banca": "SC Treinamentos",
                  "vagas": null,
                  "cadastro_reserva": true,
                  "salario_min": 1428.87,
                  "salario_max": 5519.19,
                  "taxa_min": 70,
                  "taxa_max": 70,
                  "niveis": "fundamental,medio,superior",
                  "inscricao_inicio": "2026-11-30",
                  "inscricao_fim": "2026-12-10",
                  "prova": null,
                  "edital_url": "https://exemplo.gov.br/edital.pdf",
                  "conferido_em": "2026-11-30"
                }
              ]
            }
            """;

        using var httpClient = CriarHttpClient(json);
        var provider = CriarProvider(httpClient, enabled: true);

        var catalogo = await provider.ObterConcursosAbertosAsync(
            CancellationToken.None);

        Assert.Equal("Vagalix", catalogo.Metadados.Fonte);
        Assert.Equal("CC BY 4.0", catalogo.Metadados.Licenca);
        Assert.Contains("licença", catalogo.Metadados.Atribuicao,
            StringComparison.Ordinal);
        Assert.Equal(new DateOnly(2026, 12, 10),
            catalogo.Metadados.DataReferencia);
        Assert.Equal(1, catalogo.Metadados.TotalInformado);

        var concurso = Assert.Single(catalogo.Concursos);
        Assert.Equal("prefeitura-municipal-arvoredo-sc-2026",
            concurso.IdentificadorExterno);
        Assert.Equal("Prefeitura Municipal de Arvoredo", concurso.Orgao);
        Assert.Equal("SC", concurso.Uf);
        Assert.Null(concurso.Vagas);
        Assert.True(concurso.CadastroReserva);
        Assert.Equal(1428.87m, concurso.SalarioMinimo);
        Assert.Equal(5519.19m, concurso.SalarioMaximo);
        Assert.Equal(
            new[] { "fundamental", "medio", "superior" },
            concurso.Niveis);
        Assert.Equal(new DateOnly(2026, 11, 30),
            concurso.DataInicioInscricoes);
        Assert.Equal(new DateOnly(2026, 12, 10),
            concurso.DataFimInscricoes);
        Assert.Null(concurso.DataProva);
        Assert.Equal("https://exemplo.gov.br/edital.pdf",
            concurso.UrlEditalOuPaginaOficial?.ToString());
    }

    [Fact]
    public async Task ObterConcursosAbertosAsync_NiveisVaziosENulos_PreservaValoresOpcionais()
    {
        const string json = """
            {
              "fonte": "Vagalix",
              "url": "https://www.vagalix.com.br/dados/",
              "licenca": "CC BY 4.0",
              "licenca_url": "https://creativecommons.org/licenses/by/4.0/",
              "atribuicao": "Fonte: Vagalix",
              "data_referencia": "2026-12-10",
              "atualizado_em": "2026-12-10T07:58:45-03:00",
              "total": 1,
              "concursos": [
                {
                  "slug": "concurso-sem-detalhes",
                  "orgao": "Órgão de Teste",
                  "uf": null,
                  "cidade": null,
                  "banca": null,
                  "vagas": null,
                  "cadastro_reserva": false,
                  "salario_min": null,
                  "salario_max": null,
                  "taxa_min": null,
                  "taxa_max": null,
                  "niveis": "",
                  "inscricao_inicio": null,
                  "inscricao_fim": null,
                  "prova": null,
                  "edital_url": null,
                  "conferido_em": null
                }
              ]
            }
            """;

        using var httpClient = CriarHttpClient(json);
        var provider = CriarProvider(httpClient, enabled: true);

        var catalogo = await provider.ObterConcursosAbertosAsync(
            CancellationToken.None);

        var concurso = Assert.Single(catalogo.Concursos);
        Assert.Empty(concurso.Niveis);
        Assert.Null(concurso.Uf);
        Assert.Null(concurso.Cidade);
        Assert.Null(concurso.Banca);
        Assert.Null(concurso.SalarioMinimo);
        Assert.Null(concurso.DataInicioInscricoes);
        Assert.Null(concurso.UrlEditalOuPaginaOficial);
    }

    [Fact]
    public async Task ObterConcursosAbertosAsync_IntegracaoDesabilitada_NaoRealizaRequisicao()
    {
        var handler = new ContadorHttpMessageHandler();
        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("https://www.vagalix.com.br/")
        };
        var provider = CriarProvider(httpClient, enabled: false);

        await Assert.ThrowsAsync<ConcursoProviderException>(
            () => provider.ObterConcursosAbertosAsync(
                CancellationToken.None));

        Assert.Equal(0, handler.QuantidadeRequisicoes);
    }

    [Fact]
    public async Task ObterConcursosAbertosAsync_FonteIndisponivel_LancaExcecaoNormalizada()
    {
        var handler = new ContadorHttpMessageHandler(
            HttpStatusCode.ServiceUnavailable);
        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("https://www.vagalix.com.br/")
        };
        var provider = CriarProvider(httpClient, enabled: true);

        var exception = await Assert.ThrowsAsync<ConcursoProviderException>(
            () => provider.ObterConcursosAbertosAsync(
                CancellationToken.None));

        Assert.Contains("fonte externa", exception.Message,
            StringComparison.OrdinalIgnoreCase);
    }

    private static HttpClient CriarHttpClient(string json)
    {
        return new HttpClient(new ContadorHttpMessageHandler(json))
        {
            BaseAddress = new Uri("https://www.vagalix.com.br/")
        };
    }

    private static VagalixConcursoProvider CriarProvider(
        HttpClient httpClient,
        bool enabled)
    {
        var options = Options.Create(new VagalixOptions
        {
            Enabled = enabled
        });

        return new VagalixConcursoProvider(httpClient, options);
    }

    private sealed class ContadorHttpMessageHandler : HttpMessageHandler
    {
        private readonly string? _json;
        private readonly HttpStatusCode _statusCode;

        public ContadorHttpMessageHandler()
            : this(HttpStatusCode.OK)
        {
        }

        public ContadorHttpMessageHandler(string json)
        {
            _json = json;
            _statusCode = HttpStatusCode.OK;
        }

        public ContadorHttpMessageHandler(HttpStatusCode statusCode)
        {
            _statusCode = statusCode;
        }

        public int QuantidadeRequisicoes { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            QuantidadeRequisicoes++;

            var response = new HttpResponseMessage(_statusCode);

            if (_json is not null)
            {
                response.Content = new StringContent(
                    _json,
                    Encoding.UTF8,
                    "application/json");
            }

            return Task.FromResult(response);
        }
    }
}
