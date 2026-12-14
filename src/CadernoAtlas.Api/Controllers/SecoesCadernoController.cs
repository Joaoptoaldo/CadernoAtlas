using CadernoAtlas.Api.Contracts.SecoesCaderno;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Controller responsável por gerenciar as seções de um caderno.
/// Permite listar, obter, criar, atualizar e excluir seções de um caderno específico, garantindo que as operações sejam realizadas apenas em cadernos existentes.
/// </summary>
[ApiController]
[Route("api/cadernos/{cadernoId:int}/secoes")]
public sealed class SecoesCadernoController : ControllerBase
{
    private readonly AppDbContext _dbContext;

    public SecoesCadernoController(AppDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<SecaoCadernoResponse>>>
        Listar(
            int cadernoId,
            CancellationToken cancellationToken)
    {
        var cadernoExiste = await CadernoExisteAsync(
            cadernoId,
            cancellationToken);

        if (!cadernoExiste)
        {
            return NotFound();
        }

        var secoes = await _dbContext.SecoesCaderno
            .AsNoTracking()
            .Where(secao => secao.CadernoId == cadernoId)
            .OrderBy(secao => secao.Titulo)
            .ThenBy(secao => secao.Id)
            .Select(secao => new SecaoCadernoResponse(
                secao.Id,
                secao.CadernoId,
                secao.Titulo,
                secao.CriadoEm,
                secao.AtualizadoEm,
                secao.Anotacoes.Count))
            .ToListAsync(cancellationToken);

        return Ok(secoes);
    }

    [HttpGet("{secaoId:int}")]
    public async Task<ActionResult<SecaoCadernoResponse>> ObterPorId(
        int cadernoId,
        int secaoId,
        CancellationToken cancellationToken)
    {
        var secao = await _dbContext.SecoesCaderno
            .AsNoTracking()
            .Where(secao =>
                secao.Id == secaoId &&
                secao.CadernoId == cadernoId)
            .Select(secao => new SecaoCadernoResponse(
                secao.Id,
                secao.CadernoId,
                secao.Titulo,
                secao.CriadoEm,
                secao.AtualizadoEm,
                secao.Anotacoes.Count))
            .FirstOrDefaultAsync(cancellationToken);

        if (secao is null)
        {
            return NotFound();
        }

        return Ok(secao);
    }

    [HttpPost]
    public async Task<ActionResult<SecaoCadernoResponse>> Criar(
        int cadernoId,
        [FromBody] CriarSecaoCadernoRequest request,
        CancellationToken cancellationToken)
    {
        var cadernoExiste = await CadernoExisteAsync(
            cadernoId,
            cancellationToken);

        if (!cadernoExiste)
        {
            return NotFound();
        }

        var agora = DateTime.UtcNow;

        var secao = new SecaoCaderno
        {
            CadernoId = cadernoId,
            Titulo = request.Titulo.Trim(),
            CriadoEm = agora,
            AtualizadoEm = agora
        };

        _dbContext.SecoesCaderno.Add(secao);

        var salvou = await TentarSalvarAsync(
            () => CadernoExisteAsync(cadernoId, cancellationToken),
            cancellationToken);

        if (!salvou)
        {
            return NotFound();
        }

        var resposta = MapearResposta(secao, quantidadeAnotacoes: 0);

        return CreatedAtAction(
            nameof(ObterPorId),
            new { cadernoId, secaoId = secao.Id },
            resposta);
    }

    [HttpPut("{secaoId:int}")]
    public async Task<ActionResult<SecaoCadernoResponse>> Atualizar(
        int cadernoId,
        int secaoId,
        [FromBody] AtualizarSecaoCadernoRequest request,
        CancellationToken cancellationToken)
    {
        var secao = await _dbContext.SecoesCaderno
            .FirstOrDefaultAsync(
                secao =>
                    secao.Id == secaoId &&
                    secao.CadernoId == cadernoId,
                cancellationToken);

        if (secao is null)
        {
            return NotFound();
        }

        secao.Titulo = request.Titulo.Trim();
        secao.AtualizadoEm = DateTime.UtcNow;

        var salvou = await TentarSalvarAsync(
            () => SecaoPertenceAoCadernoAsync(
                cadernoId,
                secaoId,
                cancellationToken),
            cancellationToken);

        if (!salvou)
        {
            return NotFound();
        }

        var quantidadeAnotacoes = await _dbContext.AnotacoesCaderno
            .CountAsync(
                anotacao => anotacao.SecaoCadernoId == secaoId,
                cancellationToken);

        return Ok(MapearResposta(secao, quantidadeAnotacoes));
    }

    [HttpDelete("{secaoId:int}")]
    public async Task<IActionResult> Excluir(
        int cadernoId,
        int secaoId,
        CancellationToken cancellationToken)
    {
        var secao = await _dbContext.SecoesCaderno
            .FirstOrDefaultAsync(
                secao =>
                    secao.Id == secaoId &&
                    secao.CadernoId == cadernoId,
                cancellationToken);

        if (secao is null)
        {
            return NotFound();
        }

        _dbContext.SecoesCaderno.Remove(secao);

        var salvou = await TentarSalvarAsync(
            () => SecaoPertenceAoCadernoAsync(
                cadernoId,
                secaoId,
                cancellationToken),
            cancellationToken);

        if (!salvou)
        {
            return NotFound();
        }

        return NoContent();
    }

    // Se o caderno ou a seção for excluído entre a conferência e o
    // salvamento, a FK ou a concorrência do EF estoura como exceção;
    // reconfirmando a cadeia, isso vira 404 em vez de 500. Se a cadeia
    // continua existindo, a falha é real e é relançada.
    private async Task<bool> TentarSalvarAsync(
        Func<Task<bool>> cadeiaExisteAsync,
        CancellationToken cancellationToken)
    {
        try
        {
            await _dbContext.SaveChangesAsync(cancellationToken);

            return true;
        }
        catch (Exception excecao)
            when (excecao is DbUpdateConcurrencyException
                or DbUpdateException)
        {
            _dbContext.ChangeTracker.Clear();

            if (!await cadeiaExisteAsync())
            {
                return false;
            }

            throw;
        }
    }

    private async Task<bool> SecaoPertenceAoCadernoAsync(
        int cadernoId,
        int secaoId,
        CancellationToken cancellationToken)
    {
        return await _dbContext.SecoesCaderno
            .AsNoTracking()
            .AnyAsync(
                secao =>
                    secao.Id == secaoId &&
                    secao.CadernoId == cadernoId,
                cancellationToken);
    }

    private async Task<bool> CadernoExisteAsync(
        int cadernoId,
        CancellationToken cancellationToken)
    {
        return await _dbContext.Cadernos
            .AsNoTracking()
            .AnyAsync(
                caderno => caderno.Id == cadernoId,
                cancellationToken);
    }

    private static SecaoCadernoResponse MapearResposta(
        SecaoCaderno secao,
        int quantidadeAnotacoes)
    {
        return new SecaoCadernoResponse(
            secao.Id,
            secao.CadernoId,
            secao.Titulo,
            secao.CriadoEm,
            secao.AtualizadoEm,
            quantidadeAnotacoes);
    }
}
