using CadernoAtlas.Api.Contracts.DisciplinasEdital;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Controller responsável por gerenciar as disciplinas de um edital de concurso, permitindo operações de listagem, criação, atualização e exclusão.
/// </summary>
[ApiController]
[Route("api/concursos/{concursoId:int}/disciplinas")]
public sealed class DisciplinasEditalController : ControllerBase
{
    private readonly AppDbContext _dbContext;

    public DisciplinasEditalController(AppDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<DisciplinaEditalResponse>>>
        Listar(
            int concursoId,
            CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        // Isolamento (E3.5): concurso de outro dono é 404, não
        // lista vazia; a consulta das disciplinas também
        // predica o proprietário via navegação.
        var concursoExiste = await ConcursoExisteAsync(
            concursoId, usuarioId, cancellationToken);

        if (!concursoExiste)
        {
            return NotFound();
        }

        var disciplinas = await _dbContext.DisciplinasEdital
            .AsNoTracking()
            .Where(disciplina =>
                disciplina.ConcursoId == concursoId
                && disciplina.Concurso.UsuarioId == usuarioId)
            .OrderBy(disciplina => disciplina.Ordem)
            .ThenBy(disciplina => disciplina.Nome)
            .Select(disciplina => new DisciplinaEditalResponse(
                disciplina.Id,
                disciplina.ConcursoId,
                disciplina.Nome,
                disciplina.Ordem))
            .ToListAsync(cancellationToken);

        return Ok(disciplinas);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<DisciplinaEditalResponse>> ObterPorId(
        int concursoId,
        int id,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var disciplina = await _dbContext.DisciplinasEdital
            .AsNoTracking()
            .Where(disciplina =>
                disciplina.Id == id &&
                disciplina.ConcursoId == concursoId &&
                disciplina.Concurso.UsuarioId == usuarioId)
            .Select(disciplina => new DisciplinaEditalResponse(
                disciplina.Id,
                disciplina.ConcursoId,
                disciplina.Nome,
                disciplina.Ordem))
            .FirstOrDefaultAsync(cancellationToken);

        if (disciplina is null)
        {
            return NotFound();
        }

        return Ok(disciplina);
    }

    [HttpPost]
    public async Task<ActionResult<DisciplinaEditalResponse>> Criar(
        int concursoId,
        [FromBody] CriarDisciplinaEditalRequest request,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var concursoExiste = await ConcursoExisteAsync(
            concursoId, usuarioId, cancellationToken);

        if (!concursoExiste)
        {
            return NotFound();
        }

        var disciplina = new DisciplinaEdital
        {
            ConcursoId = concursoId,
            Nome = request.Nome.Trim(),
            Ordem = request.Ordem
        };

        _dbContext.DisciplinasEdital.Add(disciplina);

        await _dbContext.SaveChangesAsync(cancellationToken);

        var resposta = MapearResposta(disciplina);

        return CreatedAtAction(
            nameof(ObterPorId),
            new { concursoId, id = disciplina.Id },
            resposta);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<DisciplinaEditalResponse>> Atualizar(
        int concursoId,
        int id,
        [FromBody] AtualizarDisciplinaEditalRequest request,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var disciplina = await _dbContext.DisciplinasEdital
            .FirstOrDefaultAsync(
                disciplina =>
                    disciplina.Id == id &&
                    disciplina.ConcursoId == concursoId &&
                    disciplina.Concurso.UsuarioId == usuarioId,
                cancellationToken);

        if (disciplina is null)
        {
            return NotFound();
        }

        disciplina.Nome = request.Nome.Trim();
        disciplina.Ordem = request.Ordem;

        await _dbContext.SaveChangesAsync(cancellationToken);

        return Ok(MapearResposta(disciplina));
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Excluir(
        int concursoId,
        int id,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var disciplina = await _dbContext.DisciplinasEdital
            .FirstOrDefaultAsync(
                disciplina =>
                    disciplina.Id == id &&
                    disciplina.ConcursoId == concursoId &&
                    disciplina.Concurso.UsuarioId == usuarioId,
                cancellationToken);

        if (disciplina is null)
        {
            return NotFound();
        }

        _dbContext.DisciplinasEdital.Remove(disciplina);

        await _dbContext.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    // Existência somente para o proprietário: concurso de
    // outro dono é inexistente para este usuário (404).
    private async Task<bool> ConcursoExisteAsync(
        int concursoId,
        Guid usuarioId,
        CancellationToken cancellationToken)
    {
        return await _dbContext.Concursos
            .AnyAsync(
                concurso =>
                    concurso.Id == concursoId
                    && concurso.UsuarioId == usuarioId,
                cancellationToken);
    }

    private static DisciplinaEditalResponse MapearResposta(
        DisciplinaEdital disciplina)
    {
        return new DisciplinaEditalResponse(
            disciplina.Id,
            disciplina.ConcursoId,
            disciplina.Nome,
            disciplina.Ordem);
    }
}