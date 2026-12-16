using CadernoAtlas.Api.Contracts.AnotacoesCaderno;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Controller responsável por gerenciar as anotações de uma seção de um caderno.
/// Permite listar, obter, criar, atualizar e excluir anotações de uma seção específica, garantindo que as operações sejam realizadas apenas em seções e cadernos existentes.
/// </summary>
[ApiController]
[Route("api/cadernos/{cadernoId:int}/secoes/{secaoId:int}/anotacoes")]
public sealed class AnotacoesCadernoController : ControllerBase
{
    private readonly AppDbContext _dbContext;

    public AnotacoesCadernoController(AppDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    [HttpGet]
    public async Task<
        ActionResult<IReadOnlyList<AnotacaoCadernoResumoResponse>>>
        Listar(
            int cadernoId,
            int secaoId,
            CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var secaoExiste = await SecaoPertenceAoCadernoAsync(
            cadernoId,
            secaoId,
            usuarioId,
            cancellationToken);

        if (!secaoExiste)
        {
            return NotFound();
        }

        // Defesa em profundidade (D-E3-6): predicado de dois
        // saltos até o proprietário do caderno.
        var anotacoes = await _dbContext.AnotacoesCaderno
            .AsNoTracking()
            .Where(anotacao =>
                anotacao.SecaoCadernoId == secaoId
                && anotacao.SecaoCaderno.Caderno.UsuarioId
                    == usuarioId)
            .OrderByDescending(anotacao => anotacao.AtualizadoEm)
            .ThenByDescending(anotacao => anotacao.Id)
            .Select(anotacao => new AnotacaoCadernoResumoResponse(
                anotacao.Id,
                cadernoId,
                anotacao.SecaoCadernoId,
                anotacao.Titulo,
                anotacao.CriadoEm,
                anotacao.AtualizadoEm))
            .ToListAsync(cancellationToken);

        return Ok(anotacoes);
    }

    [HttpGet("{anotacaoId:int}")]
    public async Task<ActionResult<AnotacaoCadernoResponse>> ObterPorId(
        int cadernoId,
        int secaoId,
        int anotacaoId,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var anotacao = await _dbContext.AnotacoesCaderno
            .AsNoTracking()
            .Where(anotacao =>
                anotacao.Id == anotacaoId &&
                anotacao.SecaoCadernoId == secaoId &&
                anotacao.SecaoCaderno.CadernoId == cadernoId &&
                anotacao.SecaoCaderno.Caderno.UsuarioId == usuarioId)
            .Select(anotacao => new AnotacaoCadernoResponse(
                anotacao.Id,
                cadernoId,
                anotacao.SecaoCadernoId,
                anotacao.Titulo,
                anotacao.ConteudoMarkdown,
                anotacao.CriadoEm,
                anotacao.AtualizadoEm))
            .FirstOrDefaultAsync(cancellationToken);

        if (anotacao is null)
        {
            return NotFound();
        }

        return Ok(anotacao);
    }

    [HttpPost]
    public async Task<ActionResult<AnotacaoCadernoResponse>> Criar(
        int cadernoId,
        int secaoId,
        [FromBody] CriarAnotacaoCadernoRequest request,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var secaoExiste = await SecaoPertenceAoCadernoAsync(
            cadernoId,
            secaoId,
            usuarioId,
            cancellationToken);

        if (!secaoExiste)
        {
            return NotFound();
        }

        var agora = DateTime.UtcNow;

        var anotacao = new AnotacaoCaderno
        {
            SecaoCadernoId = secaoId,
            Titulo = request.Titulo.Trim(),
            ConteudoMarkdown = request.ConteudoMarkdown,
            CriadoEm = agora,
            AtualizadoEm = agora
        };

        _dbContext.AnotacoesCaderno.Add(anotacao);

        var salvou = await TentarSalvarAsync(
            () => SecaoPertenceAoCadernoAsync(
                cadernoId,
                secaoId,
                usuarioId,
                cancellationToken),
            cancellationToken);

        if (!salvou)
        {
            return NotFound();
        }

        var resposta = MapearResposta(cadernoId, anotacao);

        return CreatedAtAction(
            nameof(ObterPorId),
            new { cadernoId, secaoId, anotacaoId = anotacao.Id },
            resposta);
    }

    [HttpPut("{anotacaoId:int}")]
    public async Task<ActionResult<AnotacaoCadernoResponse>> Atualizar(
        int cadernoId,
        int secaoId,
        int anotacaoId,
        [FromBody] AtualizarAnotacaoCadernoRequest request,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var anotacao = await _dbContext.AnotacoesCaderno
            .FirstOrDefaultAsync(
                anotacao =>
                    anotacao.Id == anotacaoId &&
                    anotacao.SecaoCadernoId == secaoId &&
                    anotacao.SecaoCaderno.CadernoId == cadernoId &&
                    anotacao.SecaoCaderno.Caderno.UsuarioId
                        == usuarioId,
                cancellationToken);

        if (anotacao is null)
        {
            return NotFound();
        }

        anotacao.Titulo = request.Titulo.Trim();
        anotacao.ConteudoMarkdown = request.ConteudoMarkdown;
        anotacao.AtualizadoEm = DateTime.UtcNow;

        var salvou = await TentarSalvarAsync(
            () => AnotacaoPertenceAosPaisAsync(
                cadernoId,
                secaoId,
                anotacaoId,
                usuarioId,
                cancellationToken),
            cancellationToken);

        if (!salvou)
        {
            return NotFound();
        }

        return Ok(MapearResposta(cadernoId, anotacao));
    }

    [HttpDelete("{anotacaoId:int}")]
    public async Task<IActionResult> Excluir(
        int cadernoId,
        int secaoId,
        int anotacaoId,
        CancellationToken cancellationToken)
    {
        var usuarioId = User.ObterUsuarioId();

        var anotacao = await _dbContext.AnotacoesCaderno
            .FirstOrDefaultAsync(
                anotacao =>
                    anotacao.Id == anotacaoId &&
                    anotacao.SecaoCadernoId == secaoId &&
                    anotacao.SecaoCaderno.CadernoId == cadernoId &&
                    anotacao.SecaoCaderno.Caderno.UsuarioId
                        == usuarioId,
                cancellationToken);

        if (anotacao is null)
        {
            return NotFound();
        }

        _dbContext.AnotacoesCaderno.Remove(anotacao);

        var salvou = await TentarSalvarAsync(
            () => AnotacaoPertenceAosPaisAsync(
                cadernoId,
                secaoId,
                anotacaoId,
                usuarioId,
                cancellationToken),
            cancellationToken);

        if (!salvou)
        {
            return NotFound();
        }

        return NoContent();
    }

    // Se o caderno, a seção ou a anotação for excluído entre a
    // conferência e o salvamento, a FK ou a concorrência do EF estoura
    // como exceção; reconfirmando a cadeia, isso vira 404 em vez de
    // 500. Se a cadeia continua existindo, a falha é real e é
    // relançada.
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

    private async Task<bool> AnotacaoPertenceAosPaisAsync(
        int cadernoId,
        int secaoId,
        int anotacaoId,
        Guid usuarioId,
        CancellationToken cancellationToken)
    {
        return await _dbContext.AnotacoesCaderno
            .AsNoTracking()
            .AnyAsync(
                anotacao =>
                    anotacao.Id == anotacaoId &&
                    anotacao.SecaoCadernoId == secaoId &&
                    anotacao.SecaoCaderno.CadernoId == cadernoId &&
                    anotacao.SecaoCaderno.Caderno.UsuarioId
                        == usuarioId,
                cancellationToken);
    }

    // Seção de outro dono não existe para este proprietário.
    private async Task<bool> SecaoPertenceAoCadernoAsync(
        int cadernoId,
        int secaoId,
        Guid usuarioId,
        CancellationToken cancellationToken)
    {
        return await _dbContext.SecoesCaderno
            .AsNoTracking()
            .AnyAsync(
                secao =>
                    secao.Id == secaoId &&
                    secao.CadernoId == cadernoId &&
                    secao.Caderno.UsuarioId == usuarioId,
                cancellationToken);
    }

    private static AnotacaoCadernoResponse MapearResposta(
        int cadernoId,
        AnotacaoCaderno anotacao)
    {
        return new AnotacaoCadernoResponse(
            anotacao.Id,
            cadernoId,
            anotacao.SecaoCadernoId,
            anotacao.Titulo,
            anotacao.ConteudoMarkdown,
            anotacao.CriadoEm,
            anotacao.AtualizadoEm);
    }
}
