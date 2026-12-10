using System.Net;
using CadernoAtlas.Api.Contracts.ConcursosExternos;
using CadernoAtlas.Api.Controllers;
using CadernoAtlas.Api.Services.ConcursosExternos;
using Microsoft.AspNetCore.Mvc;

namespace CadernoAtlas.Api.Tests.ConcursosExternos;

public sealed class ConcursosDescobertosControllerTests
{
    [Fact]
    public async Task Listar_SemFiltros_RetornaCatalogoPaginadoComMetadados()
    {
        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = new ConcursosDescobertosController(provider);

        var resultado = await controller.Listar(
            new DescobrirConcursosQuery(),
            CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(resultado.Result);
        var resposta = Assert.IsType<ConcursosDescobertosResponse>(ok.Value);

        Assert.Equal("Vagalix", resposta.Metadados.Fonte);
        Assert.Equal("CC BY 4.0", resposta.Metadados.Licenca);
        Assert.Equal(3, resposta.Metadados.TotalInformado);
        Assert.Equal(1, resposta.Pagina);
        Assert.Equal(20, resposta.TamanhoPagina);
        Assert.Equal(3, resposta.TotalFiltrado);
        Assert.Equal(1, resposta.TotalPaginas);
        Assert.Equal(3, resposta.Concursos.Count);
        Assert.Equal(1, provider.QuantidadeConsultas);
    }

    [Fact]
    public async Task Listar_ComFiltrosCombinados_RetornaSomenteCorrespondencias()
    {
        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = new ConcursosDescobertosController(provider);

        var resultado = await controller.Listar(
            new DescobrirConcursosQuery
            {
                Termo = "juazeiro",
                Uf = "ce",
                Banca = "consulpam",
                Escolaridade = "TECNICO"
            },
            CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(resultado.Result);
        var resposta = Assert.IsType<ConcursosDescobertosResponse>(ok.Value);

        var concurso = Assert.Single(resposta.Concursos);
        Assert.Equal("prefeitura-juazeiro-ce-2026", concurso.IdentificadorExterno);
        Assert.Equal("CE", concurso.Uf);
        Assert.Equal(1, resposta.TotalFiltrado);
    }

    [Fact]
    public async Task Listar_ComTermo_RetornaCorrespondenciasSemDiferenciarMaiusculas()
    {
        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = new ConcursosDescobertosController(provider);

        var resultado = await controller.Listar(
            new DescobrirConcursosQuery { Termo = "INSTITUTO AOCP" },
            CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(resultado.Result);
        var resposta = Assert.IsType<ConcursosDescobertosResponse>(ok.Value);

        Assert.Equal(
            "policia-militar-pe-2026",
            Assert.Single(resposta.Concursos).IdentificadorExterno);
    }

    [Fact]
    public async Task Listar_ComPaginacao_RetornaPaginaSolicitada()
    {
        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = new ConcursosDescobertosController(provider);

        var resultado = await controller.Listar(
            new DescobrirConcursosQuery
            {
                Pagina = 2,
                TamanhoPagina = 2
            },
            CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(resultado.Result);
        var resposta = Assert.IsType<ConcursosDescobertosResponse>(ok.Value);

        Assert.Equal(3, resposta.TotalFiltrado);
        Assert.Equal(2, resposta.TotalPaginas);
        Assert.Equal(2, resposta.Pagina);
        Assert.Equal("universidade-federal-rs-2026",
            Assert.Single(resposta.Concursos).IdentificadorExterno);
    }

    [Fact]
    public async Task Listar_PaginaForaDoIntervalo_RetornaListaVaziaSemFalhar()
    {
        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = new ConcursosDescobertosController(provider);

        var resultado = await controller.Listar(
            new DescobrirConcursosQuery { Pagina = int.MaxValue },
            CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(resultado.Result);
        var resposta = Assert.IsType<ConcursosDescobertosResponse>(ok.Value);

        Assert.Equal(3, resposta.TotalFiltrado);
        Assert.Empty(resposta.Concursos);
    }

    [Fact]
    public async Task Listar_ComEscolaridadeInvalida_RetornaBadRequestSemConsultarProvedor()
    {
        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = new ConcursosDescobertosController(provider);

        var resultado = await controller.Listar(
            new DescobrirConcursosQuery { Escolaridade = "pos-graduacao" },
            CancellationToken.None);

        var badRequest = Assert.IsType<BadRequestObjectResult>(resultado.Result);
        var problema = Assert.IsType<ValidationProblemDetails>(badRequest.Value);

        Assert.Contains(nameof(DescobrirConcursosQuery.Escolaridade), problema.Errors.Keys);
        Assert.Equal(0, provider.QuantidadeConsultas);
    }

    [Fact]
    public async Task Listar_ProvedorIndisponivel_Retorna503SemExporDetalhesInternos()
    {
        var provider = new FakeConcursoProvider(
            new ConcursoProviderException("detalhe interno que não deve vazar"));
        var controller = new ConcursosDescobertosController(provider);

        var resultado = await controller.Listar(
            new DescobrirConcursosQuery(),
            CancellationToken.None);

        var erro = Assert.IsType<ObjectResult>(resultado.Result);
        var problema = Assert.IsType<ProblemDetails>(erro.Value);

        Assert.Equal((int)HttpStatusCode.ServiceUnavailable, erro.StatusCode);
        Assert.DoesNotContain("detalhe interno", problema.Detail);
    }

    private static CatalogoConcursosExternos CriarCatalogo()
    {
        var metadados = new MetadadosCatalogoConcursos(
            "Vagalix",
            new Uri("https://www.vagalix.com.br/dados/"),
            "CC BY 4.0",
            new Uri("https://creativecommons.org/licenses/by/4.0/"),
            "Fonte: Vagalix, dados abertos sob licença CC BY 4.0",
            new DateOnly(2026, 12, 10),
            new DateTimeOffset(2026, 12, 10, 7, 58, 45, TimeSpan.FromHours(-3)),
            3);

        var concursos = new[]
        {
            new ConcursoDescoberto(
                "prefeitura-juazeiro-ce-2026",
                "Prefeitura Municipal de Juazeiro do Norte",
                "municipal",
                "CE",
                "Juazeiro do Norte",
                "Consulpam",
                2660,
                false,
                880m,
                12000m,
                60m,
                140m,
                ["fundamental", "medio", "superior", "tecnico"],
                new DateOnly(2026, 11, 19),
                new DateOnly(2026, 12, 10),
                null,
                new Uri("https://www.vagalix.com.br/concurso/prefeitura-juazeiro-ce-2026/"),
                new Uri("https://exemplo.gov.br/edital.pdf"),
                new DateOnly(2026, 12, 4)),
            new ConcursoDescoberto(
                "policia-militar-pe-2026",
                "Polícia Militar de Pernambuco",
                "estadual",
                "PE",
                null,
                "Instituto AOCP",
                null,
                false,
                null,
                null,
                null,
                null,
                ["medio"],
                new DateOnly(2026, 10, 5),
                new DateOnly(2026, 12, 10),
                null,
                new Uri("https://www.vagalix.com.br/concurso/policia-militar-pe-2026/"),
                null,
                new DateOnly(2026, 11, 30)),
            new ConcursoDescoberto(
                "universidade-federal-rs-2026",
                "Universidade Federal do Rio Grande do Sul",
                "federal",
                "RS",
                "Porto Alegre",
                "Fundatec",
                12,
                true,
                3000m,
                6000m,
                90m,
                150m,
                ["superior"],
                new DateOnly(2026, 12, 1),
                new DateOnly(2026, 12, 20),
                new DateOnly(2027, 1, 24),
                new Uri("https://www.vagalix.com.br/concurso/universidade-federal-rs-2026/"),
                new Uri("https://exemplo.gov.br/edital-ufrgs.pdf"),
                new DateOnly(2026, 12, 8))
        };

        return new CatalogoConcursosExternos(metadados, concursos);
    }

    private sealed class FakeConcursoProvider : IConcursoProvider
    {
        private readonly CatalogoConcursosExternos? _catalogo;
        private readonly Exception? _exception;

        public FakeConcursoProvider(CatalogoConcursosExternos catalogo)
        {
            _catalogo = catalogo;
        }

        public FakeConcursoProvider(Exception exception)
        {
            _exception = exception;
        }

        public string CodigoFonte => "vagalix";

        public int QuantidadeConsultas { get; private set; }

        public Task<CatalogoConcursosExternos> ObterConcursosAbertosAsync(
            CancellationToken cancellationToken)
        {
            QuantidadeConsultas++;

            if (_exception is not null)
            {
                throw _exception;
            }

            return Task.FromResult(_catalogo!);
        }
    }
}
