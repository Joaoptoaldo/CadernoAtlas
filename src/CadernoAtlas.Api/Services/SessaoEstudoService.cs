using CadernoAtlas.Api.Contracts.SessoesEstudo;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Interfaces;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Services;

public sealed class SessaoEstudoService : ISessaoEstudoService
{
    private readonly AppDbContext _context;
    private readonly TimeProvider _timeProvider;

    public SessaoEstudoService(
        AppDbContext context,
        TimeProvider timeProvider)
    {
        _context = context;
        _timeProvider = timeProvider;
    }

    public async Task<IReadOnlyList<SessaoEstudoResponse>> ListarAsync(
        Guid usuarioId,
        DateOnly? dataDe,
        DateOnly? dataAte,
        SituacaoSessaoEstudo? situacao,
        CancellationToken cancellationToken)
    {
        // Isolamento (E3.2): só sessões do proprietário,
        // antes dos filtros opcionais.
        var consulta = _context.SessoesEstudo
            .AsNoTracking()
            .Where(sessao => sessao.UsuarioId == usuarioId);

        if (dataDe.HasValue)
        {
            consulta = consulta.Where(
                sessao => sessao.DataPlanejada >= dataDe.Value);
        }

        if (dataAte.HasValue)
        {
            consulta = consulta.Where(
                sessao => sessao.DataPlanejada <= dataAte.Value);
        }

        if (situacao.HasValue)
        {
            consulta = consulta.Where(
                sessao => sessao.Situacao == situacao.Value);
        }

        var sessoes = await consulta
            .OrderBy(sessao => sessao.DataPlanejada)
            .ThenBy(sessao => sessao.HoraInicioPlanejada)
            .ThenBy(sessao => sessao.Id)
            .ToListAsync(cancellationToken);

        return sessoes.Select(SessaoEstudoResponse.De).ToList();
    }

    public async Task<SessaoEstudoResponse?> ObterPorIdAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken)
    {
        var sessao = await _context.SessoesEstudo
            .AsNoTracking()
            .FirstOrDefaultAsync(
                sessao => sessao.Id == id
                    && sessao.UsuarioId == usuarioId,
                cancellationToken);

        return sessao is null
            ? null
            : SessaoEstudoResponse.De(sessao);
    }

    public async Task<SessaoEstudoResultado> CriarAsync(
        Guid usuarioId,
        CriarSessaoEstudoRequest request,
        CancellationToken cancellationToken)
    {
        var vinculoInvalido = await ValidarVinculosAsync(
            usuarioId,
            request.DemandaAcademicaId,
            request.TarefaDemandaId,
            cancellationToken);

        if (vinculoInvalido is not null)
            return vinculoInvalido;

        var sessao = new SessaoEstudo
        {
            UsuarioId = usuarioId,
            Titulo = request.Titulo.Trim(),
            DataPlanejada = request.DataPlanejada!.Value,
            HoraInicioPlanejada = request.HoraInicioPlanejada!.Value,
            DuracaoPlanejadaMinutos = request.DuracaoPlanejadaMinutos,
            DemandaAcademicaId = request.DemandaAcademicaId,
            TarefaDemandaId = request.TarefaDemandaId,
            Observacoes = NormalizarOpcional(request.Observacoes)
        };

        _context.SessoesEstudo.Add(sessao);

        var falhaAoSalvar = await TentarSalvarAsync(cancellationToken);

        return falhaAoSalvar
            ?? SessaoEstudoResultado.Sucesso(SessaoEstudoResponse.De(sessao));
    }

    public async Task<SessaoEstudoResultado> AtualizarAsync(
        Guid usuarioId,
        int id,
        AtualizarSessaoEstudoRequest request,
        CancellationToken cancellationToken)
    {
        var sessao = await _context.SessoesEstudo
            .FirstOrDefaultAsync(
                sessao => sessao.Id == id
                    && sessao.UsuarioId == usuarioId,
                cancellationToken);

        if (sessao is null)
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoEncontrada);

        if (sessao.Situacao != SituacaoSessaoEstudo.Planejada)
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoPodeEditar);
        }

        var vinculoInvalido = await ValidarVinculosAsync(
            usuarioId,
            request.DemandaAcademicaId,
            request.TarefaDemandaId,
            cancellationToken);

        if (vinculoInvalido is not null)
            return vinculoInvalido;

        sessao.Titulo = request.Titulo.Trim();
        sessao.DataPlanejada = request.DataPlanejada!.Value;
        sessao.HoraInicioPlanejada = request.HoraInicioPlanejada!.Value;
        sessao.DuracaoPlanejadaMinutos = request.DuracaoPlanejadaMinutos;
        sessao.DemandaAcademicaId = request.DemandaAcademicaId;
        sessao.TarefaDemandaId = request.TarefaDemandaId;
        sessao.Observacoes = NormalizarOpcional(request.Observacoes);

        var falhaAoSalvar = await TentarSalvarAsync(cancellationToken);

        return falhaAoSalvar
            ?? SessaoEstudoResultado.Sucesso(SessaoEstudoResponse.De(sessao));
    }

    public async Task<SessaoEstudoResultado> IniciarAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken)
    {
        var sessao = await _context.SessoesEstudo
            .FirstOrDefaultAsync(
                sessao => sessao.Id == id
                    && sessao.UsuarioId == usuarioId,
                cancellationToken);

        if (sessao is null)
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoEncontrada);

        if (sessao.Situacao != SituacaoSessaoEstudo.Planejada)
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoPodeIniciar);
        }

        sessao.Situacao = SituacaoSessaoEstudo.EmAndamento;
        sessao.InicioRealEm = _timeProvider.GetUtcNow().UtcDateTime;

        await _context.SaveChangesAsync(cancellationToken);

        return SessaoEstudoResultado.Sucesso(SessaoEstudoResponse.De(sessao));
    }

    public async Task<SessaoEstudoResultado> ConcluirAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken)
    {
        var sessao = await _context.SessoesEstudo
            .FirstOrDefaultAsync(
                sessao => sessao.Id == id
                    && sessao.UsuarioId == usuarioId,
                cancellationToken);

        if (sessao is null)
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoEncontrada);

        if (sessao.Situacao != SituacaoSessaoEstudo.EmAndamento
            || sessao.InicioRealEm is null)
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoPodeConcluir);
        }

        var agora = _timeProvider.GetUtcNow().UtcDateTime;

        sessao.Situacao = SituacaoSessaoEstudo.Concluida;
        sessao.ConcluidaEm = agora;
        sessao.DuracaoRealMinutos = CalcularDuracaoRealMinutos(
            sessao.InicioRealEm.Value,
            agora);

        await _context.SaveChangesAsync(cancellationToken);

        return SessaoEstudoResultado.Sucesso(SessaoEstudoResponse.De(sessao));
    }

    public async Task<SessaoEstudoResultado> CancelarAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken)
    {
        var sessao = await _context.SessoesEstudo
            .FirstOrDefaultAsync(
                sessao => sessao.Id == id
                    && sessao.UsuarioId == usuarioId,
                cancellationToken);

        if (sessao is null)
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoEncontrada);

        if (sessao.Situacao != SituacaoSessaoEstudo.Planejada
            && sessao.Situacao != SituacaoSessaoEstudo.EmAndamento)
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoPodeCancelar);
        }

        var agora = _timeProvider.GetUtcNow().UtcDateTime;

        if (sessao.Situacao == SituacaoSessaoEstudo.EmAndamento
            && sessao.InicioRealEm is DateTime inicio)
        {
            sessao.DuracaoRealMinutos = CalcularDuracaoRealMinutos(inicio, agora);
        }

        sessao.Situacao = SituacaoSessaoEstudo.Cancelada;
        sessao.CanceladaEm = agora;

        await _context.SaveChangesAsync(cancellationToken);

        return SessaoEstudoResultado.Sucesso(SessaoEstudoResponse.De(sessao));
    }

    public async Task<SessaoEstudoResultado> ExcluirAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken)
    {
        var sessao = await _context.SessoesEstudo
            .FirstOrDefaultAsync(
                sessao => sessao.Id == id
                    && sessao.UsuarioId == usuarioId,
                cancellationToken);

        if (sessao is null)
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoEncontrada);

        if (sessao.Situacao != SituacaoSessaoEstudo.Planejada)
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.NaoPodeExcluir);
        }

        _context.SessoesEstudo.Remove(sessao);

        await _context.SaveChangesAsync(cancellationToken);

        return SessaoEstudoResultado.Sucesso();
    }

    private async Task<SessaoEstudoResultado?> TentarSalvarAsync(
        CancellationToken cancellationToken)
    {
        try
        {
            await _context.SaveChangesAsync(cancellationToken);

            return null;
        }
        catch (DbUpdateException excecao)
            when (ErrosPostgreSql.EhViolacaoDeSobreposicaoDeSessao(excecao))
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.SessaoSobreposta);
        }
        catch (DbUpdateException excecao)
            when (ErrosPostgreSql.EhDeadlock(excecao))
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.Deadlock);
        }
        catch (InvalidOperationException excecao)
            when (ErrosPostgreSql.EhDeadlock(excecao))
        {
            return SessaoEstudoResultado.Falha(
                SessaoEstudoStatus.Deadlock);
        }
    }

    private async Task<SessaoEstudoResultado?> ValidarVinculosAsync(
        Guid usuarioId,
        int? demandaAcademicaId,
        int? tarefaDemandaId,
        CancellationToken cancellationToken)
    {
        if (demandaAcademicaId.HasValue
            && tarefaDemandaId.HasValue)
        {
            return SessaoEstudoResultado.VinculoInvalido(
                nameof(CriarSessaoEstudoRequest.DemandaAcademicaId),
                "Vincule a sessão a uma demanda ou a uma tarefa, não a ambas.");
        }

        if (demandaAcademicaId is int demandaId
            && !await _context.DemandasAcademicas.AnyAsync(
                demanda => demanda.Id == demandaId
                    && demanda.UsuarioId == usuarioId,
                cancellationToken))
        {
            return SessaoEstudoResultado.VinculoInvalido(
                nameof(CriarSessaoEstudoRequest.DemandaAcademicaId),
                "A demanda acadêmica informada não existe.");
        }

        if (tarefaDemandaId is int tarefaId
            && !await _context.TarefasDemanda.AnyAsync(
                tarefa => tarefa.Id == tarefaId
                    && tarefa.DemandaAcademica.UsuarioId == usuarioId,
                cancellationToken))
        {
            return SessaoEstudoResultado.VinculoInvalido(
                nameof(CriarSessaoEstudoRequest.TarefaDemandaId),
                "A tarefa informada não existe.");
        }

        return null;
    }

    private static int CalcularDuracaoRealMinutos(
        DateTime inicio,
        DateTime fim)
    {
        var minutos = (fim - inicio).TotalMinutes;

        return Math.Max(0, (int)Math.Floor(minutos));
    }

    private static string? NormalizarOpcional(string? valor)
    {
        return string.IsNullOrWhiteSpace(valor)
            ? null
            : valor.Trim();
    }

}
