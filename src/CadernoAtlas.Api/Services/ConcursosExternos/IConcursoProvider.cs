namespace CadernoAtlas.Api.Services.ConcursosExternos;

public interface IConcursoProvider
{
    /// <summary>
    /// Código estável usado para identificar o fornecedor na persistência
    /// </summary>
    string CodigoFonte { get; }

    Task<CatalogoConcursosExternos> ObterConcursosAbertosAsync(
        CancellationToken cancellationToken);
}
