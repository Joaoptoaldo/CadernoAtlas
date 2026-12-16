using CadernoAtlas.Api.Contracts.SessoesEstudo;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Interfaces;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Mvc;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Controller para gerenciar sessões de estudo.
/// Fornece endpoints para criar, atualizar, iniciar, concluir, cancelar e excluir sessões de estudo, bem como para listar e obter detalhes de sessões específicas.
/// A coordenação das sessões fica em
/// <see cref="ISessaoEstudoService"/>; aqui resta a tradução do
/// resultado para HTTP.
/// </summary>
[ApiController]
[Route("api/sessoes-estudo")]
public sealed class SessoesEstudoController : ControllerBase
{
    private readonly ISessaoEstudoService _sessaoEstudoService;

    public SessoesEstudoController(ISessaoEstudoService sessaoEstudoService)
    {
        _sessaoEstudoService = sessaoEstudoService;
    }

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<SessaoEstudoResponse>>> Listar(
        [FromQuery] DateOnly? dataDe,
        [FromQuery] DateOnly? dataAte,
        [FromQuery] SituacaoSessaoEstudo? situacao,
        CancellationToken cancellationToken)
    {
        var sessoes = await _sessaoEstudoService.ListarAsync(
            User.ObterUsuarioId(),
            dataDe,
            dataAte,
            situacao,
            cancellationToken);

        return Ok(sessoes);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<SessaoEstudoResponse>> ObterPorId(
        int id,
        CancellationToken cancellationToken)
    {
        var sessao = await _sessaoEstudoService.ObterPorIdAsync(
            User.ObterUsuarioId(),
            id,
            cancellationToken);

        if (sessao is null)
            return NotFound();

        return Ok(sessao);
    }

    [HttpPost]
    public async Task<ActionResult<SessaoEstudoResponse>> Criar(
        CriarSessaoEstudoRequest request,
        CancellationToken cancellationToken)
    {
        var resultado = await _sessaoEstudoService.CriarAsync(
            User.ObterUsuarioId(),
            request,
            cancellationToken);

        if (TraduzirErro(resultado) is { } erro)
            return erro;

        return CreatedAtAction(
            nameof(ObterPorId),
            new { id = resultado.Resposta!.Id },
            resultado.Resposta);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<SessaoEstudoResponse>> Atualizar(
        int id,
        AtualizarSessaoEstudoRequest request,
        CancellationToken cancellationToken)
    {
        var resultado = await _sessaoEstudoService.AtualizarAsync(
            User.ObterUsuarioId(),
            id,
            request,
            cancellationToken);

        if (TraduzirErro(resultado) is { } erro)
            return erro;

        return Ok(resultado.Resposta);
    }

    [HttpPost("{id:int}/iniciar")]
    public async Task<ActionResult<SessaoEstudoResponse>> Iniciar(
        int id,
        CancellationToken cancellationToken)
    {
        var resultado = await _sessaoEstudoService.IniciarAsync(
            User.ObterUsuarioId(),
            id,
            cancellationToken);

        if (TraduzirErro(resultado) is { } erro)
            return erro;

        return Ok(resultado.Resposta);
    }

    [HttpPost("{id:int}/concluir")]
    public async Task<ActionResult<SessaoEstudoResponse>> Concluir(
        int id,
        CancellationToken cancellationToken)
    {
        var resultado = await _sessaoEstudoService.ConcluirAsync(
            User.ObterUsuarioId(),
            id,
            cancellationToken);

        if (TraduzirErro(resultado) is { } erro)
            return erro;

        return Ok(resultado.Resposta);
    }

    [HttpPost("{id:int}/cancelar")]
    public async Task<ActionResult<SessaoEstudoResponse>> Cancelar(
        int id,
        CancellationToken cancellationToken)
    {
        var resultado = await _sessaoEstudoService.CancelarAsync(
            User.ObterUsuarioId(),
            id,
            cancellationToken);

        if (TraduzirErro(resultado) is { } erro)
            return erro;

        return Ok(resultado.Resposta);
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Excluir(
        int id,
        CancellationToken cancellationToken)
    {
        var resultado = await _sessaoEstudoService.ExcluirAsync(
            User.ObterUsuarioId(),
            id,
            cancellationToken);

        if (TraduzirErro(resultado) is { } erro)
            return erro.Result!;

        return NoContent();
    }

    private ActionResult<SessaoEstudoResponse>? TraduzirErro(
        SessaoEstudoResultado resultado)
    {
        switch (resultado.Status)
        {
            case SessaoEstudoStatus.Sucesso:
                return null;
            case SessaoEstudoStatus.NaoEncontrada:
                return NotFound();
            case SessaoEstudoStatus.VinculoInvalido:
                ModelState.AddModelError(
                    resultado.CampoValidacao!,
                    resultado.MensagemValidacao!);
                return ValidationProblem(ModelState);
            case SessaoEstudoStatus.SessaoSobreposta:
                return Conflict(ObterProblemaDeSobreposicao());
            case SessaoEstudoStatus.Deadlock:
                return Conflict(ObterProblemaDeDeadlock());
            case SessaoEstudoStatus.NaoPodeEditar:
                return Conflict(new ProblemDetails
                {
                    Title = "Sessão não pode ser editada",
                    Detail = "Somente sessões planejadas podem ser editadas."
                });
            case SessaoEstudoStatus.NaoPodeIniciar:
                return Conflict(new ProblemDetails
                {
                    Title = "Não é possível iniciar a sessão",
                    Detail = "Somente sessões planejadas podem ser iniciadas."
                });
            case SessaoEstudoStatus.NaoPodeConcluir:
                return Conflict(new ProblemDetails
                {
                    Title = "Não é possível concluir a sessão",
                    Detail = "A sessão precisa estar em andamento para ser concluída."
                });
            case SessaoEstudoStatus.NaoPodeCancelar:
                return Conflict(new ProblemDetails
                {
                    Title = "Não é possível cancelar a sessão",
                    Detail = "Somente sessões planejadas ou em andamento podem ser canceladas."
                });
            case SessaoEstudoStatus.NaoPodeExcluir:
                return Conflict(new ProblemDetails
                {
                    Title = "Não é possível excluir a sessão",
                    Detail = "Somente sessões planejadas podem ser excluídas. Registros de sessões iniciadas devem ser preservados."
                });
            default:
                throw new InvalidOperationException(
                    $"Status de sessão desconhecido: {resultado.Status}.");
        }
    }

    private static ProblemDetails ObterProblemaDeSobreposicao()
    {
        return new ProblemDetails
        {
            Title = "Sessão sobreposta.",
            Detail = "Já existe uma sessão de estudo ativa que se sobrepõe ao intervalo informado.",
            Status = StatusCodes.Status409Conflict
        };
    }

    private static ProblemDetails ObterProblemaDeDeadlock()
    {
        return new ProblemDetails
        {
            Title = "Conflito de concorrência (deadlock).",
            Detail = "Ocorreu um deadlock no banco de dados. Tente novamente.",
            Status = StatusCodes.Status409Conflict
        };
    }
}
