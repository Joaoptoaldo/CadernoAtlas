using CadernoAtlas.Api.Contracts.Concursos;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Habilita a validação automática do DTO.
/// Campos obrigatórios ausentes ou textos que ultrapassem os limites definidos devem resultar em HTTP 400 Bad Request
/// </summary>
[ApiController]
[Route("api/concursos")]
public sealed class ConcursosController : ControllerBase
{
    private readonly AppDbContext _dbContext;

    public ConcursosController(AppDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<ConcursoResponse>>> Listar(
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        // Isolamento (E3.5): a lista só contém concursos do
        // proprietário; a projeção de origens externas herda
        // o filtro da raiz.
        var concursos = await _dbContext.Concursos
            .AsNoTracking() // reduz o trabalho do EF Core em consultas que não precisam editar as entidades
            .Where(concurso => concurso.UsuarioId == usuarioId)
            .OrderBy(concurso => concurso.Nome)
            .Select(concurso => new ConcursoResponse(
                concurso.Id,
                concurso.Nome,
                concurso.Orgao,
                concurso.Banca,
                concurso.NumeroEdital,
                concurso.DataPublicacao,
                concurso.DataProva,
                concurso.CriadoEm,
                concurso.OrigensExternas
                    .Select(origem => new ConcursoOrigemExternaResponse(
                        origem.CodigoFonte,
                        origem.IdentificadorExterno,
                        origem.NomeFonte,
                        origem.UrlFonte,
                        origem.UrlOrigem,
                        origem.UrlEditalOuPaginaOficial,
                        origem.Licenca,
                        origem.UrlLicenca,
                        origem.Atribuicao,
                        origem.DataReferenciaCatalogo,
                        origem.CatalogoAtualizadoEm,
                        origem.ImportadoEmUtc))
                    .ToList()))
            .ToListAsync(cancellationToken);

        return Ok(concursos);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<ConcursoResponse>> ObterPorId(
        int id,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        // Outro dono responde o mesmo 404 de inexistente.
        var concurso = await _dbContext.Concursos
            .AsNoTracking()
            .Where(concurso =>
                concurso.Id == id
                && concurso.UsuarioId == usuarioId)
            .Select(concurso => new ConcursoResponse(
                concurso.Id,
                concurso.Nome,
                concurso.Orgao,
                concurso.Banca,
                concurso.NumeroEdital,
                concurso.DataPublicacao,
                concurso.DataProva,
                concurso.CriadoEm,
                concurso.OrigensExternas
                    .Select(origem => new ConcursoOrigemExternaResponse(
                        origem.CodigoFonte,
                        origem.IdentificadorExterno,
                        origem.NomeFonte,
                        origem.UrlFonte,
                        origem.UrlOrigem,
                        origem.UrlEditalOuPaginaOficial,
                        origem.Licenca,
                        origem.UrlLicenca,
                        origem.Atribuicao,
                        origem.DataReferenciaCatalogo,
                        origem.CatalogoAtualizadoEm,
                        origem.ImportadoEmUtc))
                    .ToList()))
            .FirstOrDefaultAsync(cancellationToken);

        if (concurso is null)
        {
            return NotFound();
        }

        return Ok(concurso);
    }

    [HttpPost]
    public async Task<ActionResult<ConcursoResponse>> Criar(
        [FromBody] CriarConcursoRequest request,
        CancellationToken cancellationToken)
    {
        var concurso = new Concurso
        {
            UsuarioId = User.ObterUsuarioId(),
            Nome = request.Nome.Trim(),
            Orgao = request.Orgao.Trim(),
            Banca = NormalizarOpcional(request.Banca),
            NumeroEdital = NormalizarOpcional(request.NumeroEdital),
            DataPublicacao = request.DataPublicacao,
            DataProva = request.DataProva
        };

        _dbContext.Concursos.Add(concurso);

        // persiste o cadastro do concurso no banco de dados, gerando o Id da entidade
        await _dbContext.SaveChangesAsync(cancellationToken);

        var resposta = new ConcursoResponse(
            concurso.Id,
            concurso.Nome,
            concurso.Orgao,
            concurso.Banca,
            concurso.NumeroEdital,
            concurso.DataPublicacao,
            concurso.DataProva,
            concurso.CriadoEm,
            Array.Empty<ConcursoOrigemExternaResponse>());

        // responde com HTTP 201 e indica a URL para consultar o novo registro.
        return CreatedAtAction(
            nameof(ObterPorId),
            new { id = concurso.Id },
            resposta);
    }

    [HttpPut("{id:int}")]
    [ProducesResponseType(typeof(ConcursoResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ConcursoResponse>> Atualizar(
        int id,
        AtualizarConcursoRequest request,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var concurso = await _dbContext.Concursos
            .Include(concurso => concurso.OrigensExternas)
            .FirstOrDefaultAsync(
                concurso =>
                    concurso.Id == id
                    && concurso.UsuarioId == usuarioId,
                cancellationToken);

        if (concurso is null)
        {
            return NotFound();
        }

        concurso.Nome = request.Nome.Trim();
        concurso.Orgao = request.Orgao.Trim();
        concurso.Banca = NormalizarOpcional(request.Banca);
        concurso.NumeroEdital = NormalizarOpcional(request.NumeroEdital);
        concurso.DataPublicacao = request.DataPublicacao;
        concurso.DataProva = request.DataProva;

        await _dbContext.SaveChangesAsync(cancellationToken);

        var response = new ConcursoResponse(
            concurso.Id,
            concurso.Nome,
            concurso.Orgao,
            concurso.Banca,
            concurso.NumeroEdital,
            concurso.DataPublicacao,
            concurso.DataProva,
            concurso.CriadoEm,
            concurso.OrigensExternas
                .Select(origem => new ConcursoOrigemExternaResponse(
                    origem.CodigoFonte,
                    origem.IdentificadorExterno,
                    origem.NomeFonte,
                    origem.UrlFonte,
                    origem.UrlOrigem,
                    origem.UrlEditalOuPaginaOficial,
                    origem.Licenca,
                    origem.UrlLicenca,
                    origem.Atribuicao,
                    origem.DataReferenciaCatalogo,
                    origem.CatalogoAtualizadoEm,
                    origem.ImportadoEmUtc))
                .ToList());

        return Ok(response);
    }

    [HttpDelete("{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Excluir(
        int id,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        // Predicado na raiz protege a subárvore da cascata.
        var concurso = await _dbContext.Concursos
            .FirstOrDefaultAsync(
                concurso =>
                    concurso.Id == id
                    && concurso.UsuarioId == usuarioId,
                cancellationToken);

        if (concurso is null)
        {
            return NotFound();
        }

        _dbContext.Concursos.Remove(concurso);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    private static string? NormalizarOpcional(string? valor)
    {
        return string.IsNullOrWhiteSpace(valor)
            ? null
            : valor.Trim();
    }
}