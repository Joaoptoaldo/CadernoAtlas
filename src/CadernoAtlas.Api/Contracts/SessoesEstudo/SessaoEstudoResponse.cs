using CadernoAtlas.Api.Models;

namespace CadernoAtlas.Api.Contracts.SessoesEstudo;

public sealed record SessaoEstudoResponse(
    int Id,
    string Titulo,
    DateOnly DataPlanejada,
    TimeOnly HoraInicioPlanejada,
    int DuracaoPlanejadaMinutos,
    int? DuracaoRealMinutos,
    SituacaoSessaoEstudo Situacao,
    int? DemandaAcademicaId,
    int? TarefaDemandaId,
    string? Observacoes,
    DateTime CriadoEm,
    DateTime? InicioRealEm,
    DateTime? ConcluidaEm,
    DateTime? CanceladaEm)
{
    public static SessaoEstudoResponse De(SessaoEstudo sessao)
    {
        return new SessaoEstudoResponse(
            sessao.Id,
            sessao.Titulo,
            sessao.DataPlanejada,
            sessao.HoraInicioPlanejada,
            sessao.DuracaoPlanejadaMinutos,
            sessao.DuracaoRealMinutos,
            sessao.Situacao,
            sessao.DemandaAcademicaId,
            sessao.TarefaDemandaId,
            sessao.Observacoes,
            sessao.CriadoEm,
            sessao.InicioRealEm,
            sessao.ConcluidaEm,
            sessao.CanceladaEm);
    }
}
