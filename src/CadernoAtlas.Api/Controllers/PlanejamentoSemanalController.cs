using CadernoAtlas.Api.Contracts.PlanejamentoSemanal;
using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Interfaces;
using CadernoAtlas.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace CadernoAtlas.Api.Controllers;

/// <summary>
/// Controlador para o planejamento semanal de estudos.
/// Gerencia a obtenção de uma prévia do planejamento semanal com base nas demandas acadêmicas, disponibilidades de estudo e sessões de estudo ativas.
/// A coordenação do planejamento fica em
/// <see cref="IPlanejamentoSemanalService"/>; aqui restam a validação
/// de entrada e a tradução do resultado para HTTP.
/// </summary>
[ApiController]
[Route("api/planejamento-semanal")]
public sealed class PlanejamentoSemanalController : ControllerBase
{
    private readonly IPlanejamentoSemanalService _planejamentoSemanalService;

    public PlanejamentoSemanalController(
        IPlanejamentoSemanalService planejamentoSemanalService)
    {
        _planejamentoSemanalService = planejamentoSemanalService;
    }

    [HttpGet("previa")]
    public async Task<ActionResult<PlanejamentoSemanalResponse>> ObterPrevia(
        [FromQuery] PreviaPlanejamentoSemanalRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryObterInicioSemana(
                request.InicioSemana,
                out var inicioSemana,
                out var erro))
        {
            return BadRequest(erro);
        }

        var planejamento =
            await _planejamentoSemanalService.ObterPreviaAsync(
                User.ObterUsuarioId(),
                inicioSemana,
                cancellationToken);

        return Ok(planejamento);
    }

    [HttpPost("confirmar")]
    public async Task<ActionResult<ConfirmarPlanejamentoSemanalResponse>> Confirmar(
        ConfirmarPlanejamentoSemanalRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryObterInicioSemana(
                request.InicioSemana,
                out var inicioSemana,
                out var erro))
        {
            return BadRequest(erro);
        }

        if (request.Agora is not DateTimeOffset agoraRecebido ||
            request.Alocacoes is null)
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Proposta incompleta.",
                Detail = "Informe o instante original e as alocações da prévia.",
                Status = StatusCodes.Status400BadRequest
            });
        }

        if (request.Alocacoes.Any(alocacao => alocacao is null))
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Alocação inválida.",
                Detail = "A lista de alocações não pode conter itens nulos.",
                Status = StatusCodes.Status400BadRequest
            });
        }

        var resultado =
            await _planejamentoSemanalService.ConfirmarAsync(
                User.ObterUsuarioId(),
                inicioSemana,
                agoraRecebido,
                request.PropostaId,
                request.Alocacoes,
                cancellationToken);

        switch (resultado.Status)
        {
            case ConfirmarPlanejamentoSemanalStatus.Confirmado:
                return Ok(resultado.Resposta);
            case ConfirmarPlanejamentoSemanalStatus.PropostaDesatualizada:
                return Conflict(ObterProblemaDeProposta());
            case ConfirmarPlanejamentoSemanalStatus.SessaoSobreposta:
                return Conflict(ObterProblemaDeSobreposicao());
            case ConfirmarPlanejamentoSemanalStatus.Deadlock:
                return Conflict(ObterProblemaDeDeadlock());
            case ConfirmarPlanejamentoSemanalStatus.FalhaDeSerializacao:
                return Conflict(ObterProblemaDeSerializacao());
            default:
                throw new InvalidOperationException(
                    $"Status de confirmação desconhecido: {resultado.Status}.");
        }
    }

    private static bool TryObterInicioSemana(
        DateOnly? valor,
        out DateOnly inicioSemana,
        out ProblemDetails erro)
    {
        if (valor is not DateOnly inicio)
        {
            inicioSemana = default;
            erro = new ProblemDetails
            {
                Title = "Início de semana obrigatório.",
                Detail = "Informe InicioSemana no formato yyyy-MM-dd.",
                Status = StatusCodes.Status400BadRequest
            };
            return false;
        }

        if (inicio.DayOfWeek != DayOfWeek.Monday)
        {
            inicioSemana = default;
            erro = new ProblemDetails
            {
                Title = "Início de semana inválido.",
                Detail = "InicioSemana deve ser uma segunda-feira.",
                Status = StatusCodes.Status400BadRequest
            };
            return false;
        }

        if (inicio > DateOnly.MaxValue.AddDays(-6))
        {
            inicioSemana = default;
            erro = new ProblemDetails
            {
                Title = "Semana inválida.",
                Detail = "A semana informada ultrapassa o último dia representável.",
                Status = StatusCodes.Status400BadRequest
            };
            return false;
        }

        inicioSemana = inicio;
        erro = new ProblemDetails();
        return true;
    }

    private static ProblemDetails ObterProblemaDeProposta()
    {
        return new ProblemDetails
        {
            Title = "Proposta desatualizada.",
            Detail = "A prévia não corresponde mais aos dados atuais ou contém alocações inválidas.",
            Status = StatusCodes.Status409Conflict
        };
    }

    private static ProblemDetails ObterProblemaDeSerializacao()
    {
        return new ProblemDetails
        {
            Title = "Conflito de concorrência (serialização).",
            Detail = "Os dados foram alterados por outra operação. Obtenha uma nova prévia e tente novamente.",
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

    private static ProblemDetails ObterProblemaDeSobreposicao()
    {
        return new ProblemDetails
        {
            Title = "Sessão sobreposta.",
            Detail = "Já existe uma sessão de estudo ativa que se sobrepõe ao intervalo informado.",
            Status = StatusCodes.Status409Conflict
        };
    }
}
