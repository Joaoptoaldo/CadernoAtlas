using CadernoAtlas.Api.Contracts.SessoesEstudo;
using CadernoAtlas.Api.Models;

namespace CadernoAtlas.Api.Interfaces;

/// <summary>
/// Coordena as sessões de estudo: consultas, criação e edição com
/// validação de vínculos, e as transições de situação (iniciar,
/// concluir, cancelar e excluir) com cálculo da duração real.
/// </summary>
public interface ISessaoEstudoService
{
    Task<IReadOnlyList<SessaoEstudoResponse>> ListarAsync(
        Guid usuarioId,
        DateOnly? dataDe,
        DateOnly? dataAte,
        SituacaoSessaoEstudo? situacao,
        CancellationToken cancellationToken);

    Task<SessaoEstudoResponse?> ObterPorIdAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken);

    Task<SessaoEstudoResultado> CriarAsync(
        Guid usuarioId,
        CriarSessaoEstudoRequest request,
        CancellationToken cancellationToken);

    Task<SessaoEstudoResultado> AtualizarAsync(
        Guid usuarioId,
        int id,
        AtualizarSessaoEstudoRequest request,
        CancellationToken cancellationToken);

    Task<SessaoEstudoResultado> IniciarAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken);

    Task<SessaoEstudoResultado> ConcluirAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken);

    Task<SessaoEstudoResultado> CancelarAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken);

    Task<SessaoEstudoResultado> ExcluirAsync(
        Guid usuarioId,
        int id,
        CancellationToken cancellationToken);
}

/// <summary>
/// Desfecho de uma operação sobre uma sessão de estudo. Conflitos
/// esperados são representados aqui, sem exceção e sem conhecimento
/// de HTTP; a tradução para a resposta é do controller. Há um status
/// por transição inválida porque cada uma tem título e detalhe
/// próprios na resposta de conflito.
/// </summary>
public enum SessaoEstudoStatus
{
    Sucesso,
    NaoEncontrada,
    VinculoInvalido,
    SessaoSobreposta,
    Deadlock,
    NaoPodeEditar,
    NaoPodeIniciar,
    NaoPodeConcluir,
    NaoPodeCancelar,
    NaoPodeExcluir
}

public sealed record SessaoEstudoResultado(
    SessaoEstudoStatus Status,
    SessaoEstudoResponse? Resposta,
    string? CampoValidacao,
    string? MensagemValidacao)
{
    public static SessaoEstudoResultado Sucesso(
        SessaoEstudoResponse? resposta = null)
    {
        return new SessaoEstudoResultado(
            SessaoEstudoStatus.Sucesso,
            resposta,
            null,
            null);
    }

    public static SessaoEstudoResultado Falha(
        SessaoEstudoStatus status)
    {
        return new SessaoEstudoResultado(
            status,
            null,
            null,
            null);
    }

    public static SessaoEstudoResultado VinculoInvalido(
        string campo,
        string mensagem)
    {
        return new SessaoEstudoResultado(
            SessaoEstudoStatus.VinculoInvalido,
            null,
            campo,
            mensagem);
    }
}
