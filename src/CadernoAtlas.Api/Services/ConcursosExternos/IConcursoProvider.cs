namespace CadernoAtlas.Api.Services.ConcursosExternos;

public interface IConcursoProvider
{
    Task<CatalogoConcursosExternos> ObterConcursosAbertosAsync(
        CancellationToken cancellationToken);
}
