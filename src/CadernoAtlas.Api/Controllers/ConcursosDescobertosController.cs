using CadernoAtlas.Api.Contracts.ConcursosExternos;
using CadernoAtlas.Api.Services.ConcursosExternos;
using Microsoft.AspNetCore.Mvc;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Disponibiliza consultas ao catálogo externo sem cadastrar os resultados
/// como concursos internos do CadernoAtlas.
/// </summary>
[ApiController]
[Route("api/concursos/descobertas")]
public sealed class ConcursosDescobertosController : ControllerBase
{
    private static readonly HashSet<string> EscolaridadesPermitidas =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "fundamental",
            "medio",
            "tecnico",
            "superior"
        };

    private readonly IConcursoProvider _concursoProvider;

    public ConcursosDescobertosController(
        IConcursoProvider concursoProvider)
    {
        _concursoProvider = concursoProvider;
    }

    [HttpGet]
    [ProducesResponseType(
        typeof(ConcursosDescobertosResponse),
        StatusCodes.Status200OK)]
    [ProducesResponseType(
        typeof(ValidationProblemDetails),
        StatusCodes.Status400BadRequest)]
    [ProducesResponseType(
        typeof(ProblemDetails),
        StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<ConcursosDescobertosResponse>> Listar(
        [FromQuery] DescobrirConcursosQuery query,
        CancellationToken cancellationToken)
    {
        var escolaridade = Normalizar(query.Escolaridade);

        if (escolaridade is not null &&
            !EscolaridadesPermitidas.Contains(escolaridade))
        {
            var erro = new ValidationProblemDetails(
                new Dictionary<string, string[]>
                {
                    [nameof(query.Escolaridade)] =
                    ["Escolaridade deve ser fundamental, medio, tecnico ou superior."]
                })
            {
                Title = "Parâmetros de consulta inválidos.",
                Status = StatusCodes.Status400BadRequest
            };

            return BadRequest(erro);
        }

        CatalogoConcursosExternos catalogo;

        try
        {
            catalogo = await _concursoProvider.ObterConcursosAbertosAsync(
                cancellationToken);
        }
        catch (ConcursoProviderException)
        {
            var erro = new ProblemDetails
            {
                Title = "Fonte externa de concursos indisponível.",
                Detail = "Não foi possível consultar o catálogo externo neste momento.",
                Status = StatusCodes.Status503ServiceUnavailable
            };

            return StatusCode(StatusCodes.Status503ServiceUnavailable, erro);
        }

        var termo = Normalizar(query.Termo);
        var uf = Normalizar(query.Uf)?.ToUpperInvariant();
        var banca = Normalizar(query.Banca);

        var filtrados = catalogo.Concursos
            .Where(concurso =>
                termo is null || CorrespondeAoTermo(concurso, termo))
            .Where(concurso =>
                uf is null || string.Equals(
                    concurso.Uf,
                    uf,
                    StringComparison.OrdinalIgnoreCase))
            .Where(concurso =>
                banca is null || Contem(concurso.Banca, banca))
            .Where(concurso =>
                escolaridade is null || concurso.Niveis.Contains(
                    escolaridade,
                    StringComparer.OrdinalIgnoreCase))
            .ToArray();

        var totalFiltrado = filtrados.Length;
        var deslocamento = (long)(query.Pagina - 1) * query.TamanhoPagina;

        var concursosDaPagina = deslocamento >= totalFiltrado
            ? Array.Empty<ConcursoDescobertoResponse>()
            : filtrados
                .Skip((int)deslocamento)
                .Take(query.TamanhoPagina)
                .Select(MapearConcurso)
                .ToArray();

        var totalPaginas = (int)Math.Ceiling(
            totalFiltrado / (double)query.TamanhoPagina);

        var resposta = new ConcursosDescobertosResponse(
            MapearMetadados(catalogo.Metadados),
            query.Pagina,
            query.TamanhoPagina,
            totalFiltrado,
            totalPaginas,
            concursosDaPagina);

        return Ok(resposta);
    }

    private static bool CorrespondeAoTermo(
        ConcursoDescoberto concurso,
        string termo)
    {
        return Contem(concurso.IdentificadorExterno, termo) ||
               Contem(concurso.Orgao, termo) ||
               Contem(concurso.Cidade, termo) ||
               Contem(concurso.Banca, termo) ||
               Contem(concurso.Esfera, termo) ||
               Contem(concurso.Uf, termo);
    }

    private static bool Contem(string? valor, string termo)
    {
        return valor?.Contains(
            termo,
            StringComparison.OrdinalIgnoreCase) == true;
    }

    private static string? Normalizar(string? valor)
    {
        return string.IsNullOrWhiteSpace(valor)
            ? null
            : valor.Trim();
    }

    private static MetadadosConcursosDescobertosResponse MapearMetadados(
        MetadadosCatalogoConcursos metadados)
    {
        return new MetadadosConcursosDescobertosResponse(
            metadados.Fonte,
            metadados.UrlFonte?.ToString(),
            metadados.Licenca,
            metadados.UrlLicenca?.ToString(),
            metadados.Atribuicao,
            metadados.DataReferencia,
            metadados.AtualizadoEm,
            metadados.TotalInformado);
    }

    private static ConcursoDescobertoResponse MapearConcurso(
        ConcursoDescoberto concurso)
    {
        return new ConcursoDescobertoResponse(
            concurso.IdentificadorExterno,
            concurso.Orgao,
            concurso.Esfera,
            concurso.Uf,
            concurso.Cidade,
            concurso.Banca,
            concurso.Vagas,
            concurso.CadastroReserva,
            concurso.SalarioMinimo,
            concurso.SalarioMaximo,
            concurso.TaxaMinima,
            concurso.TaxaMaxima,
            concurso.Niveis,
            concurso.DataInicioInscricoes,
            concurso.DataFimInscricoes,
            concurso.DataProva,
            concurso.UrlOrigem?.ToString(),
            concurso.UrlEditalOuPaginaOficial?.ToString(),
            concurso.ConferidoEm);
    }
}
