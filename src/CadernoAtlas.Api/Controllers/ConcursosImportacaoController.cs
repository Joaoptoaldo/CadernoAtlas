using CadernoAtlas.Api.Contracts.Concursos;
using CadernoAtlas.Api.Contracts.ConcursosExternos;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services.ConcursosExternos;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Importa explicitamente uma descoberta externa após receber os dados internos revisados pelo usuário.
/// </summary>
[ApiController]
[Route("api/concursos/descobertas")]
public sealed class ConcursosImportacaoController : ControllerBase
{
    private const string IndiceUnicoOrigemExterna =
        "IX_OrigensExternas_UsuarioId_CodigoFonte_Identificador";

    private readonly AppDbContext _dbContext;
    private readonly IConcursoProvider _concursoProvider;

    public ConcursosImportacaoController(
        AppDbContext dbContext,
        IConcursoProvider concursoProvider)
    {
        _dbContext = dbContext;
        _concursoProvider = concursoProvider;
    }

    [HttpPost("{identificadorExterno}/importar")]
    [ProducesResponseType(typeof(ConcursoResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<ConcursoResponse>> Importar(
        string identificadorExterno,
        [FromBody] ImportarConcursoDescobertoRequest request,
        CancellationToken cancellationToken)
    {
        var identificador = NormalizarObrigatorio(identificadorExterno);

        if (identificador is null)
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Identificador externo inválido.",
                Detail = "Informe um identificador externo válido.",
                Status = StatusCodes.Status400BadRequest
            });
        }

        var usuarioId = User.ObterUsuarioId();

        // A consulta local evita uma chamada externa desnecessária para uma origem já importada
        // por este usuário; outro usuário pode importar a mesma origem.
        // O índice único continua sendo a proteção definitiva contra requisições concorrentes.
        var origemJaImportada = await _dbContext.ConcursosOrigensExternas
            .AsNoTracking()
            .AnyAsync(origem =>
                origem.UsuarioId == usuarioId &&
                origem.CodigoFonte == _concursoProvider.CodigoFonte &&
                origem.IdentificadorExterno == identificador,
                cancellationToken);

        if (origemJaImportada)
        {
            return Conflict(ErroConflitoImportacao());
        }

        CatalogoConcursosExternos catalogo;

        try
        {
            // A chamada HTTP acontece antes de abrir a transação do PostgreSQL.
            catalogo = await _concursoProvider.ObterConcursosAbertosAsync(
                cancellationToken);
        }
        catch (ConcursoProviderException)
        {
            return StatusCode(
                StatusCodes.Status503ServiceUnavailable,
                new ProblemDetails
                {
                    Title = "Fonte externa de concursos indisponível.",
                    Detail = "Não foi possível validar a descoberta externa neste momento.",
                    Status = StatusCodes.Status503ServiceUnavailable
                });
        }

        var descoberta = catalogo.Concursos.FirstOrDefault(concurso =>
            string.Equals(
                concurso.IdentificadorExterno,
                identificador,
                StringComparison.Ordinal));

        if (descoberta is null)
        {
            return NotFound(new ProblemDetails
            {
                Title = "Concurso externo não encontrado.",
                Detail = "A referência informada não está presente no catálogo externo atual.",
                Status = StatusCodes.Status404NotFound
            });
        }

        var concurso = new Concurso
        {
            UsuarioId = usuarioId,
            Nome = request.Nome.Trim(),
            Orgao = request.Orgao.Trim(),
            Banca = NormalizarOpcional(request.Banca),
            NumeroEdital = NormalizarOpcional(request.NumeroEdital),
            DataPublicacao = request.DataPublicacao,
            DataProva = request.DataProva
        };

        var origemExterna = new ConcursoOrigemExterna
        {
            UsuarioId = concurso.UsuarioId,
            Concurso = concurso,
            CodigoFonte = _concursoProvider.CodigoFonte,
            IdentificadorExterno = identificador,
            NomeFonte = catalogo.Metadados.Fonte,
            UrlFonte = catalogo.Metadados.UrlFonte?.ToString(),
            UrlOrigem = descoberta.UrlOrigem?.ToString(),
            UrlEditalOuPaginaOficial = descoberta.UrlEditalOuPaginaOficial?.ToString(),
            Licenca = catalogo.Metadados.Licenca,
            UrlLicenca = catalogo.Metadados.UrlLicenca?.ToString(),
            Atribuicao = catalogo.Metadados.Atribuicao,
            DataReferenciaCatalogo = catalogo.Metadados.DataReferencia,
            CatalogoAtualizadoEm = catalogo.Metadados.AtualizadoEm?.ToUniversalTime(),
            ImportadoEmUtc = DateTimeOffset.UtcNow
        };

        await using var transacao = await _dbContext.Database
            .BeginTransactionAsync(cancellationToken);

        _dbContext.Concursos.Add(concurso);
        _dbContext.ConcursosOrigensExternas.Add(origemExterna);

        try
        {
            await _dbContext.SaveChangesAsync(cancellationToken);
            await transacao.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException exception)
            when (EhViolacaoDeUnicidadeDaOrigemExterna(exception))
        {
            await transacao.RollbackAsync(CancellationToken.None);
            return Conflict(ErroConflitoImportacao());
        }

        var resposta = new ConcursoResponse(
            concurso.Id,
            concurso.Nome,
            concurso.Orgao,
            concurso.Banca,
            concurso.NumeroEdital,
            concurso.DataPublicacao,
            concurso.DataProva,
            concurso.CriadoEm,
            new[]
            {
                new ConcursoOrigemExternaResponse(
                    origemExterna.CodigoFonte,
                    origemExterna.IdentificadorExterno,
                    origemExterna.NomeFonte,
                    origemExterna.UrlFonte,
                    origemExterna.UrlOrigem,
                    origemExterna.UrlEditalOuPaginaOficial,
                    origemExterna.Licenca,
                    origemExterna.UrlLicenca,
                    origemExterna.Atribuicao,
                    origemExterna.DataReferenciaCatalogo,
                    origemExterna.CatalogoAtualizadoEm,
                    origemExterna.ImportadoEmUtc)
            });

        return CreatedAtAction(
            nameof(ConcursosController.ObterPorId),
            "Concursos",
            new { id = concurso.Id },
            resposta);
    }

    private static ProblemDetails ErroConflitoImportacao()
    {
        return new ProblemDetails
        {
            Title = "Concurso externo já importado.",
            Detail = "Essa referência externa já está vinculada a um concurso do CadernoAtlas.",
            Status = StatusCodes.Status409Conflict
        };
    }

    private static bool EhViolacaoDeUnicidadeDaOrigemExterna(
        DbUpdateException exception)
    {
        for (Exception? atual = exception; atual is not null; atual = atual.InnerException)
        {
            if (atual is PostgresException postgresException)
            {
                return postgresException.SqlState == PostgresErrorCodes.UniqueViolation &&
                       postgresException.ConstraintName == IndiceUnicoOrigemExterna;
            }
        }

        return false;
    }

    private static string? NormalizarObrigatorio(string? valor)
    {
        return string.IsNullOrWhiteSpace(valor)
            ? null
            : valor.Trim();
    }

    private static string? NormalizarOpcional(string? valor)
    {
        return string.IsNullOrWhiteSpace(valor)
            ? null
            : valor.Trim();
    }
}
