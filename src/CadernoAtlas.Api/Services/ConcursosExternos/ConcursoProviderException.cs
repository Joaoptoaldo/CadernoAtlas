namespace CadernoAtlas.Api.Services.ConcursosExternos;

public sealed class ConcursoProviderException : Exception
{
    public ConcursoProviderException(
        string message,
        Exception? innerException = null)
        : base(message, innerException)
    {
    }
}
