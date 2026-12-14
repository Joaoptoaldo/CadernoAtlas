namespace CadernoAtlas.Api.Contracts.AnotacoesCaderno;

public sealed record AnotacaoCadernoResponse(
    int Id,
    int CadernoId,
    int SecaoCadernoId,
    string Titulo,
    string ConteudoMarkdown,
    DateTime CriadoEm,
    DateTime AtualizadoEm
);
