using System.Net;
using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using CadernoAtlas.Api.Contracts.Concursos;
using CadernoAtlas.Api.Contracts.ConcursosExternos;
using CadernoAtlas.Api.Controllers;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services.ConcursosExternos;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Tests.ConcursosExternos;

public sealed class ConcursosImportacaoControllerTests
{
    [Fact]
    public async Task Importar_ComDadosRevisados_CriaConcursoERegistraProveniencia()
    {
        await using var connection = await AbrirBancoAsync();
        await using var dbContext = CriarDbContext(connection);
        await dbContext.Database.EnsureCreatedAsync();

        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = await CriarControllerAsync(dbContext, provider);

        var resultado = await controller.Importar(
            "prefeitura-juazeiro-ce-2026",
            CriarRequest(),
            CancellationToken.None);

        var criado = Assert.IsType<CreatedAtActionResult>(resultado.Result);
        Assert.Equal("Concursos", criado.ControllerName);
        Assert.Equal("ObterPorId", criado.ActionName);

        var concursoResponse = Assert.IsType<ConcursoResponse>(criado.Value);
        var concurso = await dbContext.Concursos
            .AsNoTracking()
            .SingleAsync();
        var origem = await dbContext.ConcursosOrigensExternas
            .AsNoTracking()
            .SingleAsync();

        Assert.Equal(concursoResponse.Id, concurso.Id);
        Assert.Equal("Concurso Público - Prefeitura de Juazeiro 2027", concurso.Nome);
        Assert.Equal("Prefeitura Municipal de Juazeiro do Norte", concurso.Orgao);
        Assert.Equal("Consulpam", concurso.Banca);
        Assert.Equal("01/2027", concurso.NumeroEdital);
        Assert.Equal(new DateOnly(2027, 1, 10), concurso.DataPublicacao);
        Assert.Equal(new DateOnly(2027, 3, 15), concurso.DataProva);

        Assert.Equal(concurso.Id, origem.ConcursoId);
        Assert.Equal("vagalix", origem.CodigoFonte);
        Assert.Equal("prefeitura-juazeiro-ce-2026", origem.IdentificadorExterno);
        Assert.Equal("Vagalix", origem.NomeFonte);
        Assert.Equal("CC BY 4.0", origem.Licenca);
        Assert.Equal(
            "https://creativecommons.org/licenses/by/4.0/",
            origem.UrlLicenca);
        Assert.Contains("Vagalix", origem.Atribuicao);
        Assert.Equal(
            "https://www.vagalix.com.br/dados/",
            origem.UrlFonte);
        Assert.Equal(
            "https://www.vagalix.com.br/concurso/prefeitura-juazeiro-ce-2026/",
            origem.UrlOrigem);
        Assert.Equal(
            "https://exemplo.gov.br/edital.pdf",
            origem.UrlEditalOuPaginaOficial);
        Assert.Equal(new DateOnly(2026, 12, 10), origem.DataReferenciaCatalogo);
        Assert.Equal(1, provider.QuantidadeConsultas);
    }

    [Fact]
    public async Task Importar_OrigemJaImportada_RetornaConflictSemConsultarProvedor()
    {
        await using var connection = await AbrirBancoAsync();
        await using var dbContext = CriarDbContext(connection);
        await dbContext.Database.EnsureCreatedAsync();

        var usuario = await SemearUsuarioAsync(dbContext);
        var concursoExistente = new Concurso
        {
            UsuarioId = usuario.Id,
            Nome = "Concurso já cadastrado",
            Orgao = "Órgão existente"
        };
        dbContext.Concursos.Add(concursoExistente);
        await dbContext.SaveChangesAsync();

        dbContext.ConcursosOrigensExternas.Add(new ConcursoOrigemExterna
        {
            UsuarioId = usuario.Id,
            ConcursoId = concursoExistente.Id,
            CodigoFonte = "vagalix",
            IdentificadorExterno = "prefeitura-juazeiro-ce-2026",
            NomeFonte = "Vagalix",
            Licenca = "CC BY 4.0",
            Atribuicao = "Fonte: Vagalix"
        });
        await dbContext.SaveChangesAsync();

        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = await CriarControllerAsync(dbContext, provider);

        var resultado = await controller.Importar(
            "prefeitura-juazeiro-ce-2026",
            CriarRequest(),
            CancellationToken.None);

        var conflito = Assert.IsType<ConflictObjectResult>(resultado.Result);
        var problema = Assert.IsType<ProblemDetails>(conflito.Value);

        Assert.Equal((int)HttpStatusCode.Conflict, conflito.StatusCode);
        Assert.Equal("Concurso externo já importado.", problema.Title);
        Assert.Equal(1, await dbContext.Concursos.CountAsync());
        Assert.Equal(1, await dbContext.ConcursosOrigensExternas.CountAsync());
        Assert.Equal(0, provider.QuantidadeConsultas);
    }

    [Fact]
    public async Task Importar_IdentificadorAusenteNoCatalogo_RetornaNotFoundSemPersistir()
    {
        await using var connection = await AbrirBancoAsync();
        await using var dbContext = CriarDbContext(connection);
        await dbContext.Database.EnsureCreatedAsync();

        var provider = new FakeConcursoProvider(CriarCatalogo());
        var controller = await CriarControllerAsync(dbContext, provider);

        var resultado = await controller.Importar(
            "identificador-inexistente",
            CriarRequest(),
            CancellationToken.None);

        var notFound = Assert.IsType<NotFoundObjectResult>(resultado.Result);
        var problema = Assert.IsType<ProblemDetails>(notFound.Value);

        Assert.Equal((int)HttpStatusCode.NotFound, notFound.StatusCode);
        Assert.Equal("Concurso externo não encontrado.", problema.Title);
        Assert.Empty(await dbContext.Concursos.ToListAsync());
        Assert.Empty(await dbContext.ConcursosOrigensExternas.ToListAsync());
        Assert.Equal(1, provider.QuantidadeConsultas);
    }

    [Fact]
    public async Task Importar_ProvedorIndisponivel_Retorna503SemPersistir()
    {
        await using var connection = await AbrirBancoAsync();
        await using var dbContext = CriarDbContext(connection);
        await dbContext.Database.EnsureCreatedAsync();

        var provider = new FakeConcursoProvider(
            new ConcursoProviderException("detalhe interno que não deve vazar"));
        var controller = await CriarControllerAsync(dbContext, provider);

        var resultado = await controller.Importar(
            "prefeitura-juazeiro-ce-2026",
            CriarRequest(),
            CancellationToken.None);

        var indisponivel = Assert.IsType<ObjectResult>(resultado.Result);
        var problema = Assert.IsType<ProblemDetails>(indisponivel.Value);

        Assert.Equal((int)HttpStatusCode.ServiceUnavailable, indisponivel.StatusCode);
        Assert.Equal("Fonte externa de concursos indisponível.", problema.Title);
        Assert.DoesNotContain("detalhe interno", problema.Detail);
        Assert.Empty(await dbContext.Concursos.ToListAsync());
        Assert.Empty(await dbContext.ConcursosOrigensExternas.ToListAsync());
    }

    private static async Task<Usuario> SemearUsuarioAsync(
        AppDbContext dbContext)
    {
        var existente = await dbContext.Users.FirstOrDefaultAsync();
        if (existente is not null)
        {
            return existente;
        }

        var usuario = new Usuario
        {
            UserName = "teste@cadernoatlas.local",
            Email = "teste@cadernoatlas.local",
            EmailConfirmed = true
        };
        dbContext.Users.Add(usuario);
        await dbContext.SaveChangesAsync();
        return usuario;
    }

    private static async Task<ConcursosImportacaoController>
        CriarControllerAsync(
            AppDbContext dbContext,
            IConcursoProvider provider)
    {
        var usuario = await SemearUsuarioAsync(dbContext);
        var controller = new ConcursosImportacaoController(
            dbContext, provider)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(
                        new ClaimsIdentity(
                            [new Claim(
                                ClaimTypes.NameIdentifier,
                                usuario.Id.ToString())],
                            "Teste"))
                }
            }
        };
        return controller;
    }

    private static ImportarConcursoDescobertoRequest CriarRequest()
    {
        return new ImportarConcursoDescobertoRequest
        {
            Nome = "  Concurso Público - Prefeitura de Juazeiro 2027  ",
            Orgao = "  Prefeitura Municipal de Juazeiro do Norte  ",
            Banca = "  Consulpam  ",
            NumeroEdital = "  01/2027  ",
            DataPublicacao = new DateOnly(2027, 1, 10),
            DataProva = new DateOnly(2027, 3, 15)
        };
    }

    private static CatalogoConcursosExternos CriarCatalogo()
    {
        var metadados = new MetadadosCatalogoConcursos(
            "Vagalix",
            new Uri("https://www.vagalix.com.br/dados/"),
            "CC BY 4.0",
            new Uri("https://creativecommons.org/licenses/by/4.0/"),
            "Fonte: Vagalix (vagalix.com.br), dados abertos sob licença CC BY 4.0",
            new DateOnly(2026, 12, 10),
            new DateTimeOffset(2026, 12, 10, 7, 58, 45, TimeSpan.FromHours(-3)),
            1);

        var concurso = new ConcursoDescoberto(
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
            new DateOnly(2027, 1, 24),
            new Uri("https://www.vagalix.com.br/concurso/prefeitura-juazeiro-ce-2026/"),
            new Uri("https://exemplo.gov.br/edital.pdf"),
            new DateOnly(2026, 12, 4));

        return new CatalogoConcursosExternos(metadados, [concurso]);
    }

    private static async Task<SqliteConnection> AbrirBancoAsync()
    {
        var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        return connection;
    }

    private static AppDbContext CriarDbContext(SqliteConnection connection)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(connection)
            .Options;

        return new AppDbContext(options);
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
