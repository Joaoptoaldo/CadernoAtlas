namespace CadernoAtlas.Api.Contracts.SecoesCaderno;

public sealed record SecaoCadernoResponse(
    int Id,
    int CadernoId,
    string Titulo,
    DateTime CriadoEm,
    DateTime AtualizadoEm,
    int QuantidadeAnotacoes
);
