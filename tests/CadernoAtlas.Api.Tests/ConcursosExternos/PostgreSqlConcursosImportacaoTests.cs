using System.Security.Claims;
using System.Threading;
using CadernoAtlas.Api.Contracts.ConcursosExternos;
using CadernoAtlas.Api.Controllers;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services.ConcursosExternos;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using CadernoAtlas.Api.Tests;

namespace CadernoAtlas.Api.Tests.ConcursosExternos;

[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlConcursosImportacaoTests(
    PostgreSqlSessoesEstudoFixture fixture)
{
    [Fact]
    public async Task Importar_DuasRequisicoesConcorrentesDaMesmaOrigem_CriaApenasUmConcurso()
    {
        var identificador = $"teste-concorrencia-{Guid.NewGuid():N}";
        var nomeConcurso = $"Concurso importado concorrente {Guid.NewGuid():N}";
        var provider = new FakeConcursoProviderComBarreira(
            CriarCatalogo(identificador));

        try
        {
            await using var contextoA = fixture.CreateDbContext();
            await using var contextoB = fixture.CreateDbContext();

            var controllerA = CriarController(contextoA, provider);
            var controllerB = CriarController(contextoB, provider);
            var request = new ImportarConcursoDescobertoRequest
            {
                Nome = nomeConcurso,
                Orgao = "Órgão de teste de concorrência",
                Banca = "Banca de teste"
            };

            // Os dois métodos iniciam a consulta local antes de o provider liberar
            // as requisições. Assim, ambos observam que a origem ainda não foi importada.
            var importacaoA = controllerA.Importar(
                identificador,
                request,
                CancellationToken.None);
            var importacaoB = controllerB.Importar(
                identificador,
                request,
                CancellationToken.None);

            var respostas = await Task.WhenAll(importacaoA, importacaoB);

            Assert.Equal(2, provider.QuantidadeConsultas);
            Assert.Single(
                respostas,
                resposta => resposta.Result is CreatedAtActionResult);

            var respostaConflito = Assert.Single(
                respostas,
                resposta => resposta.Result is ConflictObjectResult);
            var conflito = Assert.IsType<ConflictObjectResult>(respostaConflito.Result);
            var problema = Assert.IsType<ProblemDetails>(conflito.Value);
            Assert.Equal(409, conflito.StatusCode);
            Assert.Equal("Concurso externo já importado.", problema.Title);

            await using var contextoVerificacao = fixture.CreateDbContext();

            var concursosPersistidos = await contextoVerificacao.Concursos
                .AsNoTracking()
                .Where(concurso => concurso.Nome == nomeConcurso)
                .ToListAsync();

            var origensPersistidas = await contextoVerificacao.ConcursosOrigensExternas
                .AsNoTracking()
                .Where(origem =>
                    origem.CodigoFonte == provider.CodigoFonte &&
                    origem.IdentificadorExterno == identificador)
                .ToListAsync();

            Assert.Single(concursosPersistidos);
            Assert.Single(origensPersistidas);
            Assert.Equal(concursosPersistidos[0].Id, origensPersistidas[0].ConcursoId);
        }
        finally
        {
            // Remove qualquer registro criado por esta execução, inclusive se uma
            // asserção falhar. A exclusão do concurso remove a origem pela FK cascade.
            await using var contextoLimpeza = fixture.CreateDbContext();
            var concursosDaExecucao = await contextoLimpeza.Concursos
                .Where(concurso => concurso.Nome == nomeConcurso)
                .ToListAsync();

            contextoLimpeza.Concursos.RemoveRange(concursosDaExecucao);
            await contextoLimpeza.SaveChangesAsync();
        }
    }


    private ConcursosImportacaoController CriarController(
        AppDbContext contexto,
        IConcursoProvider provider) =>
        new(contexto, provider)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(
                        new ClaimsIdentity(
                            [new Claim(
                                ClaimTypes.NameIdentifier,
                                fixture.UsuarioIdTeste.ToString())],
                            "Teste"))
                }
            }
        };

    private static CatalogoConcursosExternos CriarCatalogo(string identificador)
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
            identificador,
            "Órgão de teste de concorrência",
            "municipal",
            "RS",
            "Santa Maria",
            "Banca de teste",
            1,
            false,
            null,
            null,
            null,
            null,
            ["superior"],
            null,
            null,
            null,
            new Uri($"https://www.vagalix.com.br/concurso/{identificador}/"),
            null,
            new DateOnly(2026, 12, 10));

        return new CatalogoConcursosExternos(metadados, [concurso]);
    }

    private sealed class FakeConcursoProviderComBarreira(
        CatalogoConcursosExternos catalogo) : IConcursoProvider
    {
        private readonly TaskCompletionSource _duasConsultas = new(
            TaskCreationOptions.RunContinuationsAsynchronously);
        private int _quantidadeConsultas;

        public string CodigoFonte => "vagalix";

        public int QuantidadeConsultas => Volatile.Read(ref _quantidadeConsultas);

        public async Task<CatalogoConcursosExternos> ObterConcursosAbertosAsync(
            CancellationToken cancellationToken)
        {
            if (Interlocked.Increment(ref _quantidadeConsultas) == 2)
            {
                _duasConsultas.TrySetResult();
            }

            // Falha com timeout em vez de deixar o teste travado caso a segunda
            // requisição não alcance o provider.
            await _duasConsultas.Task.WaitAsync(
                TimeSpan.FromSeconds(15),
                cancellationToken);

            return catalogo;
        }
    }
}
