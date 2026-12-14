namespace CadernoAtlas.Api.Contracts.AnotacoesCaderno;

public sealed record AnotacaoCadernoResumoResponse(
    int Id,
    int CadernoId,
    int SecaoCadernoId,
    string Titulo,
    DateTime CriadoEm,
    DateTime AtualizadoEm
);
